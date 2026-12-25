'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../functions/screenshot_api/index');
const { ENV, fakeBackend, withServer } = require('./helpers');

const KEY = ENV.SCREENSHOT_API_KEY;
const BODY = JSON.stringify({ url: 'https://www.zoho.com/' });

function run(callback, { env = ENV, backend = fakeBackend(), connect = async () => backend, logs = [] } = {}) {
  const handler = createHandler({ connect, env, log: (...args) => logs.push(args), serviceOptions: { follow: async (url) => url } });
  return withServer(handler, (base) => callback((init = {}, path = '/screenshots') =>
    fetch(base + path, { method: 'POST', body: init.method ? undefined : BODY, ...init, headers: { 'x-api-key': KEY, ...init.headers } })));
}

test('201 for a new screenshot, then 200 for the same one', () => run(async (request) => {
  const first = await request();
  assert.equal(first.status, 201);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.match((await first.json()).imageUrl, /^https:/);
  assert.equal((await request()).status, 200);
}));

test('a missing or wrong key is 401 and never reaches Catalyst', async () => {
  let connected = 0;
  const connect = async () => { connected += 1; return fakeBackend(); };
  await run(async (request) => {
    assert.equal((await request({ headers: { 'x-api-key': '' } })).status, 401);
    assert.equal((await request({ headers: { 'x-api-key': `${KEY}x` } })).status, 401);
  }, { connect });
  await run(async (request) => {
    assert.equal((await request({ headers: { 'x-api-key': '' } })).status, 401);
    assert.equal((await request({ headers: { 'x-api-key': 'undefined' } })).status, 401);
  }, { connect, env: { ...ENV, SCREENSHOT_API_KEY: undefined } });
  assert.equal(connected, 0);
});

test('bad requests get a 4xx answer', () => run(async (request) => {
  assert.equal((await request({ body: '{' })).status, 400);
  assert.equal((await request({ body: '{}' })).status, 400);
  assert.equal((await request({ body: '{"url":"http://169.254.169.254/"}' })).status, 422);
  assert.equal((await request({ body: 'x'.repeat(9000) })).status, 413);
  assert.equal((await request({ method: 'GET' })).status, 405);
  assert.equal((await request({}, '/other')).status, 404);
}));

test('wrong settings stop the API instead of being ignored', async () => {
  for (const change of [{ ALLOWED_HOSTS: '' }, { STRATUS_BUCKET: '' }, { LINK_TTL_SECONDS: '10' }, { KEEP_HOURS: '49' }, { MAX_IMAGE_MB: 'x' }]) {
    await run(async (request) => assert.equal((await request()).status, 500), { env: { ...ENV, ...change } });
  }
});

test('an SDK error is vague for the caller, and its headers stay out of the log', async () => {
  const logs = [];
  const connect = async () => { throw { code: 'app/AUTH_ERROR', message: 'detail', value: { headers: { 'x-zc-admin-cred-token': 'token-value' } } }; };
  await run(async (request) => {
    const response = await request();
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes('detail'));
  }, { logs, connect });
  assert.ok(JSON.stringify(logs).includes('detail'));
  assert.ok(!JSON.stringify(logs).includes('token-value'));
});
