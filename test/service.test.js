'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { takeScreenshot } = require('../functions/screenshot_api/lib/service');
const { readConfig } = require('../functions/screenshot_api/lib/options');
const { ApiError } = require('../functions/screenshot_api/lib/errors');
const { ENV, fakeBackend } = require('./helpers');

const config = readConfig(ENV);
const URL_A = 'https://www.zoho.com/';
let clock = 1_800_000_000_000;
const shoot = (body, backend, options = {}) =>
  takeScreenshot(body, backend, config, { follow: async (url) => url, now: () => clock, log: () => {}, ...options });

test('a recent screenshot is reused, an old one is not', async () => {
  const backend = fakeBackend();
  const first = await shoot({ url: URL_A, maxAgeSeconds: 60 }, backend);
  assert.equal(first.reused, false);
  clock += 60_000;
  const second = await shoot({ url: `${URL_A}#part`, maxAgeSeconds: 60 }, backend);
  assert.equal(second.reused, true);
  assert.equal(second.imageUrl, first.imageUrl);
  clock += 1;
  assert.equal((await shoot({ url: URL_A, maxAgeSeconds: 60 }, backend)).reused, false);
  assert.equal((await shoot({ url: URL_A, maxAgeSeconds: 0 }, backend)).reused, false);
  assert.equal(backend.rendered.length, 3);
});

test('different options never share a picture', async () => {
  const backend = fakeBackend();
  for (const extra of [{}, { width: 400 }, { height: 400 }, { fullPage: true }]) {
    assert.equal((await shoot({ url: URL_A, ...extra }, backend)).reused, false);
  }
  assert.equal((await shoot({ url: `${URL_A}?a=1` }, backend)).reused, false);
  assert.ok([...backend.cache.keys()].every((key) => key.length <= 50));
});

test('paths that differ only in upper and lower case never share a picture', async () => {
  const backend = fakeBackend();
  await shoot({ url: `${URL_A}About` }, backend);
  assert.equal((await shoot({ url: `${URL_A}about` }, backend)).reused, false);
  assert.equal((await shoot({ url: `${URL_A.toUpperCase()}About` }, backend)).reused, true); // a host name has no case
});

test('a deleted file is not handed out again', async () => {
  const backend = fakeBackend();
  await shoot({ url: URL_A }, backend);
  backend.objects.clear();
  assert.equal((await shoot({ url: URL_A }, backend)).reused, false);
});

test('the file outlives both the reuse time and the last link', async () => {
  const backend = fakeBackend();
  await shoot({ url: URL_A }, backend);
  const [{ ttlSeconds }] = backend.objects.values();
  assert.ok(ttlSeconds > config.keepSeconds + config.linkSeconds);
  assert.equal(backend.hours, 24);
});

test('a cache failure costs a screenshot and nothing else', async () => {
  const fail = async () => { throw { statusCode: 500, code: 'INTERNAL', message: 'down' }; };
  assert.equal((await shoot({ url: URL_A }, fakeBackend({ readRecent: fail, rememberRecent: fail }))).reused, false);
  assert.equal((await shoot({ url: URL_A }, fakeBackend({ readRecent: async () => ({ odd: true }) }))).reused, false);
});

test('20 overlapping requests all get a working link', async () => {
  const backend = fakeBackend();
  const results = await Promise.all(Array.from({ length: 20 }, () => shoot({ url: URL_A }, backend)));
  assert.equal(backend.objects.size, backend.rendered.length);
  assert.equal(new Set(results.map((r) => r.imageUrl)).size, backend.rendered.length);
  // They are not merged into one screenshot. The README says so.
  assert.equal(backend.rendered.length, 20);
  assert.equal((await shoot({ url: URL_A }, backend)).reused, true);
});

test('the browser gets the checked URL, and nothing when a check fails', async () => {
  const backend = fakeBackend();
  await shoot({ url: 'http://zoho.com/' }, backend, { follow: async () => new URL(URL_A) });
  assert.equal(backend.rendered[0].url, URL_A);
  const follow = async () => { throw new ApiError(422, 'target_not_allowed', 'no'); };
  await assert.rejects(shoot({ url: 'https://b.com/' }, backend, { follow }), { status: 422 });
  await assert.rejects(shoot({ url: 'http://127.0.0.1/' }, backend), { status: 422 });
  assert.equal(backend.rendered.length, 1);
});

test('an answer that is not an image is an error and is not stored', async () => {
  const backend = fakeBackend({ render: async () => Buffer.from('<html>Error</html>') });
  await assert.rejects(shoot({ url: URL_A }, backend), { status: 502 });
  assert.equal(backend.objects.size, 0);
});

test('a page that hangs ends in a 504', async () => {
  const backend = fakeBackend({ render: () => new Promise(() => {}) });
  await assert.rejects(shoot({ url: URL_A }, backend, { totalMs: 50 }), { status: 504, code: 'timeout' });
});

test('wrong options are refused', async () => {
  for (const extra of [{ width: 319 }, { width: 1921 }, { width: '800' }, { height: 239 }, { height: 1e9 }, { width: 800.5 }, { format: 'webp' },
    { fullPage: 'yes' }, { maxAgeSeconds: -1 }, { maxAgeSeconds: 86401 }, { cookies: 'a=b' }]) {
    await assert.rejects(shoot({ url: URL_A, ...extra }, fakeBackend()), { status: 400 }, JSON.stringify(extra));
  }
  for (const body of [null, [], 'x', 5]) await assert.rejects(shoot(body, fakeBackend()), { status: 400 });
});
