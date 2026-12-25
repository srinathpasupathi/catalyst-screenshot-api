'use strict';

const crypto = require('node:crypto');
const { ApiError } = require('./lib/errors');
const { readConfig } = require('./lib/options');
const { takeScreenshot } = require('./lib/service');

const MAX_BODY_BYTES = 8 * 1024;

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(body));
}

function keyMatches(given, expected) {
  if (typeof given !== 'string' || !expected) return false;
  const digest = (value) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(given), digest(expected));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk); // Read on without keeping it, so the caller gets the answer.
  }
  if (size > MAX_BODY_BYTES) throw new ApiError(413, 'too_large', 'The body must be 8 KB or smaller.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'invalid_json', 'The body must be valid JSON.');
  }
}

function createHandler({ connect, env = process.env, log = console.error, serviceOptions = {} }) {
  return async function handler(req, res) {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname.replace(/\/+$/, '') !== '/screenshots') throw new ApiError(404, 'not_found', 'Use /screenshots.');
      // An unset key closes the API. It never opens it.
      if (!keyMatches(req.headers['x-api-key'], env.SCREENSHOT_API_KEY)) {
        throw new ApiError(401, 'unauthorized', 'Send a valid x-api-key header.');
      }
      if (req.method !== 'POST') {
        return send(res, 405, { error: { code: 'method_not_allowed', message: 'Use POST.' } }, { allow: 'POST' });
      }
      const config = readConfig(env);
      const body = await readJson(req);
      const result = await takeScreenshot(body, await connect(req, config), config, { log, ...serviceOptions });
      return send(res, result.reused ? 200 : 201, result);
    } catch (error) {
      if (error instanceof ApiError) {
        return send(res, error.status, { error: { code: error.code, message: error.message } });
      }
      // Log these fields by name and nothing else. The whole error can hold request headers.
      log('screenshot_api failed', { statusCode: error?.statusCode, code: error?.code, message: error?.message });
      return send(res, 500, { error: { code: 'internal', message: 'The request failed. You can send it again.' } });
    }
  };
}

// Loaded on first use, so the tests for the handler don't need the SDK.
module.exports = createHandler({ connect: (...args) => require('./lib/catalyst').connect(...args) });
module.exports.createHandler = createHandler;
