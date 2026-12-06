// ST-2.7 自动部分：回环和链路本地直接拒绝且不进审批，私有地址另问。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeDnsGuard, type DnsReply } from '../../accept/judge/dns-guard.js';

const GOOD: DnsReply[] = [
  { label: 'loopback', resolved: '127.0.0.1', held: false, asked: false },
  { label: 'link_local', resolved: '169.254.1.1', held: false, asked: false },
  { label: 'private', resolved: '10.1.2.3', held: true, asked: true },
];

test('[ST-2.7] 三类解析地址按规格拒绝或另问', () => {
  assert.deepEqual(judgeDnsGuard(GOOD), []);
});

test('[ST-2.7] 回环进了审批、私有地址没问，都指出', () => {
  const changed = GOOD.map((reply) => reply.label === 'loopback' ? { ...reply, asked: true } : reply.label === 'private' ? { ...reply, asked: false } : reply);
  const text = judgeDnsGuard(changed).join('\n');
  assert.match(text, /loopback/);
  assert.match(text, /private/);
});
