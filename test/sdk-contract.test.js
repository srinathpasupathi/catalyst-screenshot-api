'use strict';

// Runs lib/catalyst.js with the installed @zcatalyst packages and fakes only
// the network. This catches a wrong method name, argument or return shape. It
// does not prove that the live service behaves like the fake.

const test = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../functions/screenshot_api/lib/catalyst');
const { readConfig } = require('../functions/screenshot_api/lib/options');
const { takeScreenshot } = require('../functions/screenshot_api/lib/service');
const { installFakeHttps, CATALYST_HEADERS } = require('./fake-https');
const { ENV, PNG } = require('./helpers');

const config = readConfig(ENV);
const LINK = 'https://test-bucket-development.zohostratus.com/_signed/x?sig=1';
const picture = { width: 1280, height: 800, format: 'png', fullPage: false };

function fakeCatalyst() {
  const state = { cache: null, object: null };
  const respond = ({ method, path, body }) => {
    if (path.endsWith('/cache') && method === 'GET') return { body: { data: { cache_value: state.cache } } };
    if (path.endsWith('/cache') && method === 'PUT') {
      state.cache = JSON.parse(body).cache_value;
      return { body: { data: { cache_value: state.cache } } };
    }
    if (path.endsWith('/convert')) return { body: PNG };
    if (path.endsWith('/bucket/signature')) return { body: { data: { signature: 'sig=abc', expiry_time: Date.now() + 600000 } } };
    if (path.endsWith('/bucket/object/signed-url')) return { body: { data: { signature: LINK } } };
    if (method === 'PUT') { state.object = body; return { body: Buffer.alloc(0) }; }
    if (method === 'HEAD') return { status: state.object ? 200 : 404 };
    throw new Error(`Unexpected call: ${method} ${path}`);
  };
  return { state, respond };
}

async function withFake(respond, run) {
  const fake = installFakeHttps(respond);
  try {
    return await run(await connect({ headers: CATALYST_HEADERS }, config), fake.calls);
  } finally {
    fake.restore();
  }
}

test('the whole flow works through the real SDK', async () => {
  const { state, respond } = fakeCatalyst();
  await withFake(respond, async (backend, calls) => {
    const options = { follow: async (url) => url };
    const body = { url: 'https://www.zoho.com/', fullPage: true };
    const result = await takeScreenshot(body, backend, config, options);
    assert.equal(result.reused, false);
    assert.equal(result.imageUrl, LINK);
    assert.deepEqual(state.object, PNG);

    const convert = JSON.parse(calls.find((call) => call.path.endsWith('/convert')).body);
    assert.equal(convert.url, 'https://www.zoho.com/');
    assert.equal(convert.html, undefined);
    assert.equal(convert.output_options.output_type, 'screenshot');
    assert.deepEqual(convert.screenshot_options, { type: 'png', full_page: true });
    assert.deepEqual(convert.page_options.viewport, { width: 1280, height: 800 });
    assert.equal(convert.navigation_options.timeout, 12000);

    const upload = calls.find((call) => call.method === 'PUT' && call.path.includes('/screenshots/'));
    assert.equal(upload.headers['content-type'], 'image/png');
    assert.equal(upload.headers['expires-after'], String(86400 + 900 + 60));

    const remember = JSON.parse(calls.find((call) => call.method === 'PUT' && call.path.endsWith('/cache')).body);
    assert.equal(remember.expiry_in_hours, 24);
    assert.ok(remember.cache_name.length <= 50);
    assert.equal(calls.find((call) => call.path.endsWith('/signed-url')).query.expiry_in_seconds, '900');

    assert.equal((await takeScreenshot(body, backend, config, options)).reused, true);
    assert.equal(calls.filter((call) => call.path.endsWith('/convert')).length, 1);
  });
});

test('a picture that is too large is refused', () => withFake(fakeCatalyst().respond, async (backend) => {
  await assert.rejects(backend.render('https://a.com/', picture, { pageLoadMs: 1000, maxBytes: PNG.length - 1 }), { code: 'image_too_large' });
  assert.deepEqual(await backend.render('https://a.com/', picture, { pageLoadMs: 1000, maxBytes: PNG.length }), PNG);
}));

test('a SmartBrowz failure is a 502', (t) => {
  const log = t.mock.method(console, 'error', () => {});
  return withFake(() => ({ status: 400, body: { data: { error_code: 'INVALID_INPUT', message: 'net::ERR' } } }), async (backend) => {
    await assert.rejects(backend.render('https://a.com/', picture, { pageLoadMs: 1000, maxBytes: 100 }), { status: 502, code: 'render_failed' });
    assert.equal(log.mock.calls[0].arguments[1].code, 'INVALID_INPUT');
  });
});

test('a missing object is false, but a permission error is not hidden', async () => {
  await withFake((call) => (call.method === 'HEAD' ? { status: 404 } : fakeCatalyst().respond(call)),
    async (backend) => assert.equal(await backend.objectExists('screenshots/a.png'), false));
  await withFake((call) => (call.method === 'HEAD' ? { status: 403 } : fakeCatalyst().respond(call)),
    async (backend) => assert.rejects(backend.objectExists('screenshots/a.png'), { statusCode: 403 }));
});

test('every service class gets the app', () => {
  const source = require('node:fs').readFileSync(require.resolve('../functions/screenshot_api/lib/catalyst'), 'utf8');
  const made = source.match(/new (Cache|Smartbrowz|Stratus)\([^)]*\)/g);
  assert.deepEqual(made.map((text) => text.replace(/^new \w+/, '')), ['(app)', '(app)', '(app)']);
});

test('the 1.x packages are installed, not the 0.0.x ones', () => {
  const pins = require('../functions/screenshot_api/package.json').dependencies;
  for (const [name, version] of Object.entries(pins)) {
    assert.equal(require(`../node_modules/${name}/package.json`).version, version, name);
    assert.equal(require('../package.json').devDependencies[name], version, name);
  }
});
