'use strict';

// Follows plain HTTP redirects from the function before the browser sees the
// URL, and checks every hop. The browser makes its own requests later, so this
// lowers the risk and does not remove it. See "What this cannot stop" in README.md.

const dns = require('node:dns/promises');
const http = require('node:http');
const https = require('node:https');
const { ApiError } = require('./errors');
const { isPublicAddress, parseTarget, refused } = require('./target');

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const unreachable = () => new ApiError(422, 'target_unreachable', 'The website did not answer.');

async function resolvePublic(host, lookupAll) {
  let addresses;
  try {
    addresses = await lookupAll(host);
  } catch {
    throw refused();
  }
  // One private address among several is enough to refuse: the browser may pick that one.
  if (!addresses.length || !addresses.every((entry) => isPublicAddress(entry.address))) throw refused();
  return addresses;
}

/** Reads the status and the Location header, connecting only to the given addresses. */
function requestHead(url, addresses, signal) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(url, {
      method: 'GET',
      agent: false,
      signal,
      headers: { accept: 'text/html,*/*;q=0.8', 'user-agent': 'catalyst-screenshot-api' },
      // Uses the addresses that were just checked, so a second DNS answer can't
      // send this request somewhere else.
      lookup: (_host, options, callback) => {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
      }
    }, (response) => {
      resolve({ status: response.statusCode, location: response.headers.location });
      response.destroy(); // The body isn't needed.
    });
    request.on('error', reject);
    request.end();
  });
}

/** Returns the URL after redirects. Throws ApiError if any hop is not acceptable. */
async function followRedirects(url, {
  allowedHosts,
  timeoutMs,
  lookupAll = (host) => dns.lookup(host, { all: true }),
  readHead = requestHead
}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const addresses = await resolvePublic(current.hostname, lookupAll);
    let head;
    try {
      head = await readHead(current, addresses, signal);
    } catch {
      throw unreachable();
    }
    // A 403 or a 500 is still a page that can be photographed.
    if (!REDIRECTS.has(head.status) || !head.location) return current;
    try {
      current = parseTarget(new URL(head.location, current).href, allowedHosts);
    } catch {
      throw refused();
    }
  }
  throw new ApiError(422, 'too_many_redirects', `The website redirected more than ${MAX_REDIRECTS} times.`);
}

module.exports = { followRedirects, requestHead };
