'use strict';

// The only file that talks to Catalyst.

const { zcAuth } = require('@zcatalyst/auth');
const { Cache } = require('@zcatalyst/cache');
const { Smartbrowz } = require('@zcatalyst/smartbrowz');
const { Stratus } = require('@zcatalyst/stratus');
const { ApiError } = require('./errors');

async function collect(stream, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) { // leaving the loop early also closes the stream
    size += chunk.length;
    if (size > maxBytes) throw new ApiError(422, 'image_too_large', 'The screenshot is larger than this service allows.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function connect(req, { bucketName }) {
  // Admin scope, because callers are other systems with an API key, so there is
  // no signed-in Catalyst user, and because signed links need it. index.js has
  // checked the API key before this runs.
  const app = await zcAuth.init(req, { scope: 'admin' });
  // Always pass the app to the service class, so calls run with the scope you chose.
  const smartbrowz = new Smartbrowz(app);
  const bucket = new Stratus(app).bucket(bucketName);
  const cache = new Cache(app).segment();

  return {
    async readRecent(key) {
      let value;
      try {
        value = await cache.getValue(key);
      } catch (error) {
        if (error?.statusCode === 404) return null;
        throw error;
      }
      return value ? JSON.parse(value) : null;
    },

    async rememberRecent(key, entry, hours) {
      // update() also inserts a missing key. put() is only for new keys.
      await cache.update(key, JSON.stringify(entry), hours);
    },

    async render(url, picture, { pageLoadMs, maxBytes }) {
      let stream;
      try {
        stream = await smartbrowz.takeScreenshot(url, {
          screenshot_options: {
            type: picture.format,
            full_page: picture.fullPage,
            ...(picture.format === 'jpeg' ? { quality: 80 } : {})
          },
          page_options: { viewport: { width: picture.width, height: picture.height }, javascript_enabled: true },
          navigation_options: { timeout: pageLoadMs, wait_until: 'load' }
        });
      } catch (error) {
        console.error('SmartBrowz failed', { statusCode: error?.statusCode, code: error?.code, message: error?.message });
        throw new ApiError(502, 'render_failed', 'The browser could not take a screenshot of this page.');
      }
      return collect(stream, maxBytes);
    },

    async saveImage(key, image, { contentType, ttlSeconds }) {
      await bucket.putObject(key, image, { contentType, ttl: String(ttlSeconds) });
    },

    async objectExists(key) {
      try {
        // Without throwErr, a permission problem would also look like a missing object.
        return await bucket.headObject(key, { throwErr: true });
      } catch (error) {
        if (error?.statusCode === 404) return false;
        throw error;
      }
    },

    async signedUrl(key, seconds) {
      const result = await bucket.generatePreSignedUrl(key, 'GET', { expiryIn: String(seconds) });
      if (typeof result?.signature !== 'string') throw new Error('Stratus did not return a signed link.');
      return result.signature;
    }
  };
}

module.exports = { connect };
