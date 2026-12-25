'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isPublicAddress, parseAllowedHosts, parseTarget } = require('../functions/screenshot_api/lib/target');

const parse = (url, hosts = ['*']) => parseTarget(url, hosts);

test('normal websites are accepted and tidied up', () => {
  assert.equal(parse('https://www.zoho.com/catalyst/?a=1#top').href, 'https://www.zoho.com/catalyst/?a=1');
  assert.equal(parse('HTTP://WWW.Zoho.com:80').href, 'http://www.zoho.com/');
  assert.equal(parse('https://zoho.com./').href, 'https://zoho.com/');
});

test('IP addresses are refused in every notation', () => {
  for (const host of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '8.8.8.8', '2130706433', '0x7f.1', '0177.0.0.1', '127.1',
    '127.0.0.1.', '[::1]', '[::ffff:10.0.0.1]', '[2606:4700::1111]', '①②⑦.0.0.1']) {
    assert.throws(() => parse(`http://${host}/`), { code: 'target_not_allowed' }, host);
  }
});

test('private names are refused', () => {
  for (const host of ['localhost', 'LOCALHOST.', 'app.localhost', 'intranet', 'db.internal', 'metadata.google.internal',
    'printer.local', 'router.lan', 'nas.home.arpa', 'x.internal.']) {
    assert.throws(() => parse(`https://${host}/`), { code: 'target_not_allowed' }, host);
  }
});

test('other schemes, ports, credentials and broken values are refused', () => {
  for (const url of ['file:///etc/passwd', 'ftp://zoho.com/', 'javascript:alert(1)', 'data:text/html,hi', 'gopher://zoho.com/',
    'https://zoho.com:8443/', 'https://zoho.com:80/', 'http://zoho.com:22/', 'https://user:pw@example.com/', 'https://user@example.com/',
    'zoho.com', '//zoho.com/', '', 'https://', `https://zoho.com/${'a'.repeat(2048)}`, 5, null, undefined, ['https://zoho.com/'], {}]) {
    assert.throws(() => parse(url), { status: 400, code: 'invalid_url' }, String(url));
  }
});

test('the allow-list matches whole names only', () => {
  const hosts = parseAllowedHosts(' example.com, *.Example.org ');
  assert.ok(parse('https://example.com/', hosts));
  assert.ok(parse('https://a.b.example.org/', hosts));
  for (const host of ['www.example.com', 'notexample.com', 'example.com.evil.net', 'example.org', 'badexample.org']) {
    assert.throws(() => parse(`https://${host}/`, hosts), { code: 'target_not_allowed' }, host);
  }
});

test('an unset or wrong allow-list is an error, not an open door', () => {
  for (const text of [undefined, '', ' , ', 'https://example.com', 'example.com/*', '*.', '*,example.com', 'com']) {
    assert.throws(() => parseAllowedHosts(text), /ALLOWED_HOSTS/, String(text));
  }
});

test('only public addresses count as public', () => {
  for (const address of ['8.8.8.8', '172.15.255.255', '172.32.0.1', '100.63.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a00:1450::1']) {
    assert.equal(isPublicAddress(address), true, address);
  }
  for (const address of ['0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.0.0.192', '192.168.1.1', '198.18.0.1', '203.0.113.9', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '64:ff9b::a00:1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%en0', 'ff02::1',
    '2001::1', '2001:db8::1', '2002:a00:1::', 'not-an-address', '']) {
    assert.equal(isPublicAddress(address), false, address);
  }
});
