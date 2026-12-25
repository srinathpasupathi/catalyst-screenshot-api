'use strict';

const http = require('node:http');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('picture')]);
const ENV = { SCREENSHOT_API_KEY: 'test-only-key', STRATUS_BUCKET: 'test-bucket', ALLOWED_HOSTS: '*' };

/** In-memory stand-in for lib/catalyst.js. Every call yields first, so overlapping requests really overlap. */
function fakeBackend(changes = {}) {
  const cache = new Map();
  const objects = new Map();
  const rendered = [];
  const pause = () => new Promise((resolve) => setImmediate(resolve));
  return {
    cache, objects, rendered,
    async readRecent(key) { await pause(); return cache.has(key) ? JSON.parse(cache.get(key)) : null; },
    async rememberRecent(key, entry, hours) { await pause(); cache.set(key, JSON.stringify(entry)); this.hours = hours; },
    async render(url, picture) { await pause(); rendered.push({ url, picture }); return PNG; },
    async saveImage(key, image, options) { await pause(); objects.set(key, options); },
    async objectExists(key) { await pause(); return objects.has(key); },
    async signedUrl(key, seconds) { return `https://files.example.test/${key}?ttl=${seconds}`; },
    ...changes
  };
}

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await run(`http://127.0.0.1:${server.address().port}`, server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { ENV, PNG, fakeBackend, withServer };
