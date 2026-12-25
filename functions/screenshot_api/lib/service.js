'use strict';

const crypto = require('node:crypto');
const { ApiError } = require('./errors');
const { readOptions } = require('./options');
const { followRedirects } = require('./probe');
const { parseTarget } = require('./target');

// An Advanced I/O function has 30 seconds. Stop earlier, so the caller gets an answer.
const TOTAL_MS = 25000;
const PROBE_MS = 6000;
const PAGE_LOAD_MS = 12000;

const MAGIC = { png: Buffer.from([0x89, 0x50, 0x4e, 0x47]), jpeg: Buffer.from([0xff, 0xd8, 0xff]) };

/** One shared deadline. The SDK calls have no timeout of their own. */
function timeLimit(ms) {
  const ends = performance.now() + ms;
  return async function within(promise) {
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new ApiError(504, 'timeout', 'Taking the screenshot took too long.')),
        Math.max(0, ends - performance.now())
      );
    });
    try {
      return await Promise.race([promise, late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Same page and same options, same key. 43 characters: Cache allows 50. */
function reuseKey(url, picture) {
  return crypto.createHash('sha256')
    .update(JSON.stringify([url.href, picture.width, picture.height, picture.format, picture.fullPage]))
    .digest('base64url');
}

async function findRecent({ key, maxAgeSeconds, backend, now, log }) {
  if (maxAgeSeconds === 0) return null;
  try {
    const entry = await backend.readRecent(key);
    if (!entry || typeof entry.objectKey !== 'string' || !Number.isFinite(entry.takenAt)) return null;
    if (now - entry.takenAt > maxAgeSeconds * 1000) return null;
    return await backend.objectExists(entry.objectKey) ? entry : null;
  } catch (error) {
    // Reuse saves time and money, but a new screenshot is a correct answer too.
    log('could not look for a recent screenshot', { code: error?.code, message: error?.message });
    return null;
  }
}

async function takeScreenshot(body, backend, config, {
  follow = followRedirects, now = Date.now, log = console.error, totalMs = TOTAL_MS
} = {}) {
  const { picture, maxAgeSeconds } = readOptions(body, config);
  const target = parseTarget(body.url, config.allowedHosts);
  const within = timeLimit(totalMs);
  const key = reuseKey(target, picture);

  const answer = async (entry, reused) => ({
    reused,
    takenAt: new Date(entry.takenAt).toISOString(),
    format: picture.format,
    bytes: entry.bytes,
    imageUrl: await within(backend.signedUrl(entry.objectKey, config.linkSeconds)),
    expiresInSeconds: config.linkSeconds
  });

  const recent = await within(findRecent({ key, maxAgeSeconds, backend, now: now(), log }));
  if (recent) return answer(recent, true);

  const finalUrl = await within(follow(target, { allowedHosts: config.allowedHosts, timeoutMs: PROBE_MS }));
  const takenAt = now();
  const image = await within(backend.render(finalUrl.href, picture, {
    pageLoadMs: PAGE_LOAD_MS, maxBytes: config.maxImageBytes
  }));
  const magic = MAGIC[picture.format];
  if (!image.subarray(0, magic.length).equals(magic)) {
    throw new ApiError(502, 'render_failed', 'The browser did not return an image.');
  }

  // A new name each time, so a link that was already given out never changes its picture.
  const entry = {
    objectKey: `screenshots/${key}/${takenAt}-${crypto.randomUUID()}.${picture.format === 'png' ? 'png' : 'jpg'}`,
    takenAt,
    bytes: image.length
  };
  // Kept for longer than it can be reused, so the last link still works for its whole life.
  await within(backend.saveImage(entry.objectKey, image, {
    contentType: `image/${picture.format}`, ttlSeconds: config.keepSeconds + config.linkSeconds + 60
  }));
  const result = await answer(entry, false);
  try {
    await within(backend.rememberRecent(key, entry, config.keepSeconds / 3600));
  } catch (error) {
    log('could not remember the screenshot for reuse', { code: error?.code, message: error?.message });
  }
  return result;
}

module.exports = { takeScreenshot };
