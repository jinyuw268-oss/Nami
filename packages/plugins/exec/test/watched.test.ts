// 2nd Quantification (06 Section 4.4): Noise dropped, two paths of hard link removed. Pure function, uninvited process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WatchedDenial } from '@product/contracts';
import type { EpochMs, RunId } from '@product/protocol';
import { isNoise, linkTargets, recordsOf, splitCandidates } from '../src/sandbox/watched.js';

const RUN = 'run_01J00000000000000000000000' as RunId;
const AT = 1_000 as EpochMs;

function watched(operation: string, target: string, op: WatchedDenial['op'] = 'read'): WatchedDenial {
  return { runId: RUN, op, operation, target, pid: 10, at: AT };
}

// Pure string classification, without touching file systems: path using a fictional root... without a system catalogue or a work catalogue spelling (the space in the warehouse path, multiple cut).
const WORK = '/work';
const DATA = '/data/app';
const PRODUCT = '/product/app';
const OUTSIDE = '/outside';

const context = { protectedRoots: [DATA, PRODUCT], writable: (target: string): boolean => target.startsWith(`${WORK}/`) };

test('[06-4.4][Z-409] mach-lookup com.apple.diagnosticd 是打底规则带来的噪声：丢掉；别的 mach-lookup、别的服务名都不丢', () => {
  assert.equal(isNoise(watched('mach-lookup', 'com.apple.diagnosticd')), true);
  assert.deepEqual(recordsOf(watched('mach-lookup', 'com.apple.diagnosticd'), context), []);
  assert.equal(recordsOf(watched('mach-lookup', 'com.apple.pasteboard.1'), context).length, 1);
  assert.equal(recordsOf(watched('file-read-data', 'com.apple.diagnosticd'), context).length, 1);
  assert.equal(recordsOf(watched('mach-lookup', 'com.apple.diagnosticd.extra'), context).length, 1);
});

test('[06-4.4] 普通记录：来源 os_log，操作、目标、时间照搬；目标为空写 unknown', () => {
  assert.deepEqual(recordsOf(watched('file-write-create', '/x/y', 'write'), context), [{ op: 'write', target: '/x/y', via: 'os_log', at: AT }]);
  assert.deepEqual(recordsOf(watched('file-read-data', ''), context), [{ op: 'read', target: 'unknown', via: 'os_log', at: AT }]);
});

test('[06-4.4][Z-410] 硬链接两个路径、切得清：拆成两条，不在允许写范围里的排前面', () => {
  const records = recordsOf(watched('forbidden-link-priv', `${WORK}/a.txt ${OUTSIDE}/passwd`, 'write'), context);
  assert.deepEqual(records.map((record) => record.target), [`${OUTSIDE}/passwd`, `${WORK}/a.txt`]);
  assert.equal(records.every((record) => record.op === 'write' && record.via === 'os_log'), true);
});

test('[06-4.4][Z-410] 硬链接任一路径落在受保护的位置：只报那一个，按受保护的判', () => {
  assert.deepEqual(linkTargets(`${WORK}/a.txt ${DATA}/journal/x`, context), [`${DATA}/journal/x`]);
  assert.deepEqual(linkTargets(`${PRODUCT}/bin/tool ${WORK}/link`, context), [`${PRODUCT}/bin/tool`]);
});

test('[06-4.4][Z-410] 路径里有空格、切法不止一种：任何一种切法碰到受保护的位置就报那个路径，都不碰就整段原样报成一个目标', () => {
  assert.equal(splitCandidates(`${WORK}/my /notes ${OUTSIDE}/passwd`).length, 2);
  assert.deepEqual(linkTargets(`${WORK}/my /notes ${DATA}/x`, context), [`${DATA}/x`]);
  assert.deepEqual(linkTargets(`${WORK}/my /notes ${OUTSIDE}/passwd`, context), [`${WORK}/my /notes ${OUTSIDE}/passwd`]);
});

test('[06-4.4][Z-410] 拆不出两个路径：整段原样报', () => {
  assert.deepEqual(linkTargets('/only/one/path', context), ['/only/one/path']);
  assert.deepEqual(linkTargets('relative thing', context), ['relative thing']);
});
