import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalAddress, isPublicAddress } from '../src/proxy/address.js';

// Address processing of filter agents (06 Section 4.3 "Decomposition first and then Alternative to Address", 05 Section 5.2, 10 SR-18 The same rule is given to the 05 and the actual connection is the same.
// Several aliases (0.0.0.0: IPv4 Map IPv6 The cost machine's address must be returned before the decision level is connected to the Internet.

test('[SR-18] canonicalAddress：规范的 IPv4 原样返回，IPv6 转小写并压缩', () => {
  assert.equal(canonicalAddress('127.0.0.1'), '127.0.0.1');
  assert.equal(canonicalAddress('8.8.8.8'), '8.8.8.8');
  assert.equal(canonicalAddress('2001:DB8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(canonicalAddress('FE80::1'), 'fe80::1');
  assert.equal(canonicalAddress('::1'), '::1');
  assert.equal(canonicalAddress('64:ff9b::808:808'), '64:ff9b::808:808');
});

test('[SR-18] canonicalAddress：IPv4 映射的 IPv6 还原成 IPv4（两种写法都认），否则连映射地址等于连本机的 IPv4', () => {
  assert.equal(canonicalAddress('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(canonicalAddress('::ffff:7f00:1'), '127.0.0.1');
  assert.equal(canonicalAddress('::FFFF:8.8.8.8'), '8.8.8.8');
  assert.equal(canonicalAddress('0:0:0:0:0:ffff:a00:1'), '10.0.0.1');
});

test('[SR-18] canonicalAddress：0.0.0.0 一带和 :: 连的就是本机，按回环写法交出去判', () => {
  assert.equal(canonicalAddress('0.0.0.0'), '127.0.0.1');
  assert.equal(canonicalAddress('0.1.2.3'), '127.0.0.1');
  assert.equal(canonicalAddress('::'), '::1');
  assert.equal(canonicalAddress('::ffff:0.0.0.0'), '127.0.0.1');
});

test('[SR-18] canonicalAddress：不是合格的 IP 返回 undefined（含带区号的、IPv4 兼容写法、带方括号的、有空白的、主机名）', () => {
  for (const bad of ['', 'localhost', 'example.com', '1.2.3', '256.1.1.1', '01.2.3.4', ' 8.8.8.8', '8.8.8.8 ', '[::1]', 'fe80::1%en0', '127.0.0.1%x',
    '::127.0.0.1', '::7f00:1', '::8.8.8.8', 'gggg::1', '1:2:3:4:5:6:7:8:9']) {
    assert.equal(canonicalAddress(bad), undefined, JSON.stringify(bad));
  }
});

test('[SR-18] isPublicAddress：公网 IPv4 和 IPv6 才算，边界两侧各验一次', () => {
  for (const address of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '9.255.255.255', '11.0.0.1', '172.15.255.255', '172.32.0.1', '100.63.255.255',
    '100.128.0.1', '169.253.0.1', '192.167.0.1', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::808:808']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('[SR-18] isPublicAddress：回环、私有、链路本地、共享地址、保留段、组播都不算公网（含映射和 NAT64 里藏着的）', () => {
  for (const address of ['127.0.0.1', '127.255.255.254', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '100.127.255.255', '0.0.0.0', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255', '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.19.255.255',
    '198.51.100.7', '203.0.113.9', '192.88.99.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1', '2002:808:808::1', '2001::1', '3fff::1', '::ffff:127.0.0.1',
    '::ffff:10.0.0.1', '64:ff9b::7f00:1', '64:ff9b::a00:1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('[SR-18] isPublicAddress：不是 IP 的一律不算公网（主机名、空串、带区号的）', () => {
  for (const bad of ['example.com', '', 'fe80::1%en0', '8.8.8']) assert.equal(isPublicAddress(bad), false, JSON.stringify(bad));
});
