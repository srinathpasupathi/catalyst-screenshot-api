'use strict';

// Decides which URLs and which IP addresses are acceptable. No network here.

const net = require('node:net');
const { ApiError } = require('./errors');

const MAX_URL_LENGTH = 2048;

// Names that are for private or special use, so they never lead to a public website.
const PRIVATE_SUFFIXES = [
  'localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'private',
  'home.arpa', 'test', 'invalid', 'example', 'onion', 'alt'
];

const blockedV4 = new net.BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, which includes cloud metadata services
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4]
]) blockedV4.addSubnet(network, prefix, 'ipv4');

// For IPv6, only global unicast is acceptable, minus the parts that can carry
// an IPv4 address inside (Teredo, 6to4) or are for documentation.
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new net.BlockList();
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  blockedV6.addSubnet(network, prefix, 'ipv6');
}

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blockedV4.check(address, 'ipv4');
  if (family === 6) return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
  return false;
}

// One answer for every refused address, so the API can't be used to find out
// which private names exist.
const refused = () => new ApiError(422, 'target_not_allowed', 'This URL cannot be used. It must lead to a public website that this service allows.');

/** '*' means any public website. An unset value is an error, so opening the API up is a choice. */
function parseAllowedHosts(text) {
  if (String(text || '').trim() === '*') return ['*'];
  const hosts = String(text || '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
  if (!hosts.length) throw new Error('ALLOWED_HOSTS is not set. List host names, or use * for any public website.');
  for (const host of hosts) {
    if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) {
      throw new Error('ALLOWED_HOSTS must be host names separated by commas, such as example.com,*.example.org.');
    }
  }
  return hosts;
}

function hostAllowed(host, allowedHosts) {
  return allowedHosts.some((entry) => entry === '*' ||
    (entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry));
}

/** Returns a URL object that passed every check that needs no network. */
function parseTarget(input, allowedHosts) {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_URL_LENGTH) {
    throw new ApiError(400, 'invalid_url', `url must be a string of 1 to ${MAX_URL_LENGTH} characters.`);
  }
  let url;
  try {
    // The parser also turns forms such as http://2130706433/ and http://0x7f.1/
    // into 127.0.0.1, so everything after this line sees the real host.
    url = new URL(input);
  } catch {
    throw new ApiError(400, 'invalid_url', 'url must be a complete URL, such as https://www.zoho.com/.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ApiError(400, 'invalid_url', 'url must start with https:// or http://.');
  }
  if (url.username || url.password) throw new ApiError(400, 'invalid_url', 'url must not contain a user name or password.');
  if (url.port) throw new ApiError(400, 'invalid_url', 'url must use the standard port.');

  const host = url.hostname.replace(/\.$/, '');
  if (host !== url.hostname) url.hostname = host;
  if (host.startsWith('[') || net.isIP(host) || !host.includes('.')) throw refused();
  if (PRIVATE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) throw refused();
  if (!hostAllowed(host, allowedHosts)) throw refused();
  url.hash = '';
  return url;
}

module.exports = { isPublicAddress, parseAllowedHosts, parseTarget, refused };
