'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { followRedirects, requestHead } = require('../functions/screenshot_api/lib/probe');
const { withServer } = require('./helpers');

const PUBLIC = [{ address: '8.8.8.8', family: 4 }];

/** `pages` maps a URL to the Location it redirects to, `dns` a host to its addresses. */
function run(start, { pages = {}, dns = {}, allowedHosts = ['*'] } = {}) {
  const visited = [];
  return followRedirects(new URL(start), {
    allowedHosts,
    timeoutMs: 1000,
    lookupAll: async (host) => dns[host] || PUBLIC,
    readHead: async (url) => {
      visited.push(url.href);
      return pages[url.href] ? { status: 302, location: pages[url.href] } : { status: 200 };
    }
  }).then((url) => ({ href: url.href, visited }), (error) => { error.visited = visited; throw error; });
}

test('redirects are followed, including relative ones', async () => {
  const { href } = await run('http://a.com/', { pages: { 'http://a.com/': 'https://b.com/x/y', 'https://b.com/x/y': '../z' } });
  assert.equal(href, 'https://b.com/z');
});

test('a redirect to a private place is refused and never requested', async () => {
  for (const location of ['http://169.254.169.254/latest/meta-data/', 'http://localhost/', 'http://[::1]/', 'file:///etc/passwd',
    'https://b.com:9200/', '//10.0.0.1/', 'http://u:p@b.com/']) {
    await assert.rejects(run('https://a.com/', { pages: { 'https://a.com/': location } }), (error) => {
      assert.equal(error.code, 'target_not_allowed', location);
      assert.deepEqual(error.visited, ['https://a.com/']);
      return true;
    });
  }
});

test('a public name with a private address is refused before any request', async () => {
  for (const address of ['10.0.0.5', '169.254.169.254', '::1', '::ffff:127.0.0.1']) {
    const dns = { 'a.com': [...PUBLIC, { address, family: address.includes(':') ? 6 : 4 }] };
    await assert.rejects(run('https://a.com/', { dns }), (error) => error.code === 'target_not_allowed' && error.visited.length === 0);
    await assert.rejects(run('https://b.com/', { dns, pages: { 'https://b.com/': 'https://a.com/' } }), { code: 'target_not_allowed' });
  }
  await assert.rejects(run('https://a.com/', { dns: { 'a.com': [] } }), { code: 'target_not_allowed' });
});

test('the allow-list also applies to redirects', async () => {
  const options = { allowedHosts: ['a.com', '*.a.com'], pages: { 'https://a.com/': 'https://www.a.com/', 'https://www.a.com/': 'https://b.com/' } };
  await assert.rejects(run('https://a.com/', options), { code: 'target_not_allowed' });
  assert.equal((await run('https://a.com/', { ...options, pages: { 'https://a.com/': 'https://www.a.com/' } })).href, 'https://www.a.com/');
});

test('a redirect loop ends', async () => {
  await assert.rejects(run('https://a.com/', { pages: { 'https://a.com/': 'https://a.com/' } }), { code: 'too_many_redirects' });
});

test('a name that does not resolve gets the same answer as a private one', async () => {
  const options = { allowedHosts: ['*'], timeoutMs: 1000, readHead: async () => ({ status: 200 }) };
  const answers = [];
  for (const lookupAll of [async () => { throw new Error('ENOTFOUND'); }, async () => [{ address: '10.0.0.1', family: 4 }]]) {
    await followRedirects(new URL('https://a.com/'), { ...options, lookupAll }).catch((error) => answers.push([error.status, error.code, error.message]));
  }
  assert.equal(answers.length, 2);
  assert.deepEqual(answers[0], answers[1]);
});

// The next tests use real sockets on this machine, without the address check.
test('the request goes to the checked address and not to a new DNS answer', () => withServer((req, res) => {
  res.writeHead(302, { location: 'https://next.com/', 'x-host': req.headers.host });
  res.end();
}, async (_base, port) => {
  // This name can't be resolved, so an answer proves that the given address was used.
  const head = await requestHead(new URL(`http://site.invalid:${port}/`), [{ address: '127.0.0.1', family: 4 }], AbortSignal.timeout(2000));
  assert.deepEqual(head, { status: 302, location: 'https://next.com/' });
}));

test('a website that never answers, or never stops sending, does not hold the function', () => withServer((req, res) => {
  if (req.url === '/silent') return;
  res.writeHead(200);
  const timer = setInterval(() => res.write('x'.repeat(65536)), 1);
  res.on('close', () => clearInterval(timer));
}, async (_base, port) => {
  const at = [{ address: '127.0.0.1', family: 4 }];
  await assert.rejects(requestHead(new URL(`http://site.invalid:${port}/silent`), at, AbortSignal.timeout(100)));
  assert.equal((await requestHead(new URL(`http://site.invalid:${port}/endless`), at, AbortSignal.timeout(2000))).status, 200);
}));
