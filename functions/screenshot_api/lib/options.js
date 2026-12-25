'use strict';

const { ApiError } = require('./errors');
const { parseAllowedHosts } = require('./target');

const FIELDS = ['url', 'width', 'height', 'format', 'fullPage', 'maxAgeSeconds'];

function wholeNumber(name, value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ApiError(400, 'invalid_option', `${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

/** Everything about the request except the URL. */
function readOptions(body, config) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'invalid_json', 'The body must be a JSON object.');
  }
  if (Object.keys(body).some((key) => !FIELDS.includes(key))) {
    throw new ApiError(400, 'invalid_option', `Unknown field. Use only ${FIELDS.join(', ')}.`);
  }
  const { width = 1280, height = 800, format = 'png', fullPage = false, maxAgeSeconds = 3600 } = body;
  if (format !== 'png' && format !== 'jpeg') throw new ApiError(400, 'invalid_option', 'format must be png or jpeg.');
  if (typeof fullPage !== 'boolean') throw new ApiError(400, 'invalid_option', 'fullPage must be true or false.');
  return {
    picture: {
      width: wholeNumber('width', width, 320, 1920),
      height: wholeNumber('height', height, 240, 2160),
      format,
      fullPage
    },
    maxAgeSeconds: wholeNumber('maxAgeSeconds', maxAgeSeconds, 0, config.keepSeconds)
  };
}

function setting(env, name, fallback, min, max) {
  const value = Number(env[name] || fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function readConfig(env) {
  if (!env.STRATUS_BUCKET) throw new Error('STRATUS_BUCKET is not set.');
  return {
    bucketName: env.STRATUS_BUCKET,
    allowedHosts: parseAllowedHosts(env.ALLOWED_HOSTS),
    linkSeconds: setting(env, 'LINK_TTL_SECONDS', 900, 30, 604800), // the range Stratus documents
    keepSeconds: setting(env, 'KEEP_HOURS', 24, 1, 48) * 3600, // a cache item lives for 48 hours at most
    maxImageBytes: setting(env, 'MAX_IMAGE_MB', 10, 1, 50) * 1024 * 1024
  };
}

module.exports = { readConfig, readOptions };
