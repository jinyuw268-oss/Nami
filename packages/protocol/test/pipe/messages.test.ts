import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOT_TIMEOUT_MS, encodePipeLine, HANDSHAKE_FAILURES, HELPER_UNSUPPORTED_ERROR, JOURNAL_WRITE_FAILED, PICK_FOLDER_HOLD_MS, parseServiceToShellLine, parseShellToServiceLine, STARTING_PHASES,
  STARTING_STALL_MS, type ComponentsReport, type ServiceToShell, type ShellToService,
} from '../../src/index.js';

// False start-up password: prefix 43 base64url Character, text with FAKE-Start (only this way to submit hooks).
const BODY = `FAKE-${'A'.repeat(38)}`;
const BOOT_SECRET = `lgc_${BODY}`;
const OTHER_CODE = `lgc_FAKE-${'B'.repeat(38)}`;

const REPORT: ComponentsReport = {
  components: [{ slot: 'journal', plugin: 'builtin.journal', version: '0.1.0', trust: 'builtin', builtin: true, protected: true, state: 'active' }],
  assembly: { source: 'data_dir', revision: 1, drift: false },
};

// 08 Section 9.2 ShellToService Each message is one article (with optional fields written and none written).
const SHELL_TO_SERVICE: readonly ShellToService[] = [
  { type: 'boot', v: 1, bootSecret: BOOT_SECRET },
  { type: 'mint_login_code', id: 1 },
  { type: 'mint_login_code', id: 2, holder: 'shell', ttlSec: 30 },
  { type: 'stop', reason: 'user' },
  { type: 'stop', reason: 'signal', graceMs: 10000 },
  { type: 'owner_confirm_result', id: 'oc-1', decision: 'confirmed' },
  { type: 'owner_confirm_result', id: 'oc-2', decision: 'expired' },
  { type: 'owner_confirm_result', id: 'oc-3', decision: 'busy' },
  { type: 'folder_picked', id: 3, paths: ['work-folder'] },
  { type: 'folder_picked', id: 4, paths: null },
  { type: 'helper_started', id: 5, ok: true, pid: 4242 },
  { type: 'helper_started', id: 6, ok: false, error: 'spawn_failed' },
  { type: 'helper_started', id: 7, ok: false, error: HELPER_UNSUPPORTED_ERROR },
];

const SERVICE_TO_SHELL: readonly ServiceToShell[] = [
  { type: 'starting', phase: 'opening_journal' },
  { type: 'ready', v: 1, apiVersion: 1, port: 52311, pid: 777, mode: 'desktop', startedAt: 1790000000000 },
  { type: 'ready', v: 1, apiVersion: 1, port: 52311, pid: 777, mode: 'standalone', startedAt: 1790000000000, loginUrl: `http://127.0.0.1:52311/#login=${OTHER_CODE}` },
  { type: 'login_code', id: 1, code: OTHER_CODE, expiresAt: 1790000060000 },
  { type: 'failed', code: 'port_unavailable', message: '端口被占用' },
  { type: 'failed', code: 'journal_write_failed', message: '磁盘已满' },
  { type: 'stopping', reason: 'shell' },
  { type: 'owner_confirm', id: 'oc-1', title: '清空全部历史', body: ['会删除全部任务记录。', '如果你刚才没有在桌面窗口里发起这个操作，请点取消。'], level: 'highest', expiresAt: 1790000300000 },
  { type: 'components', report: REPORT },
  { type: 'pick_folder', id: 7, purpose: 'workspace', multiple: false },
  { type: 'start_helper', id: 8, port: 52400, secret: 'FAKE-helper-once' },
];

function shellCase(name: string, value: unknown): void {
  test(`[08 第 9.2 节] ShellToService 拒绝：${name}`, () => {
    assert.equal(parseShellToServiceLine(JSON.stringify(value)).ok, false);
  });
}

function serviceCase(name: string, value: unknown): void {
  test(`[08 第 9.2 节] ServiceToShell 拒绝：${name}`, () => {
    assert.equal(parseServiceToShellLine(JSON.stringify(value)).ok, false);
  });
}

test('[08 第 9.2 节] ShellToService：每种消息编码成一行再解析，得到同样的值', () => {
  for (const message of SHELL_TO_SERVICE) {
    const line = encodePipeLine(message);
    assert.ok(line.endsWith('\n') && line.indexOf('\n') === line.length - 1, '恰好一行');
    const parsed = parseShellToServiceLine(line.trimEnd());
    assert.deepEqual(parsed, { ok: true, value: message }, message.type);
  }
});

test('[08 第 9.2 节] ServiceToShell：每种消息编码成一行再解析，得到同样的值', () => {
  for (const message of SERVICE_TO_SHELL) {
    const line = encodePipeLine(message);
    assert.ok(line.endsWith('\n') && line.indexOf('\n') === line.length - 1, '恰好一行');
    const parsed = parseServiceToShellLine(line.trimEnd());
    assert.deepEqual(parsed, { ok: true, value: message }, message.type);
  }
});

test('[08 第 9.2 节] 消息表覆盖 08 列出的全部 type：6 条进、9 条出', () => {
  assert.deepEqual(new Set(SHELL_TO_SERVICE.map((m) => m.type)), new Set(['boot', 'mint_login_code', 'stop', 'owner_confirm_result', 'folder_picked', 'helper_started']));
  assert.deepEqual(
    new Set(SERVICE_TO_SHELL.map((m) => m.type)),
    new Set(['starting', 'ready', 'login_code', 'failed', 'stopping', 'owner_confirm', 'components', 'pick_folder', 'start_helper']),
  );
});

test('[08 第 9.2 节] 两个方向互不接受对方的消息', () => {
  for (const message of SERVICE_TO_SHELL) assert.equal(parseShellToServiceLine(JSON.stringify(message)).ok, false, message.type);
  for (const message of SHELL_TO_SERVICE) assert.equal(parseServiceToShellLine(JSON.stringify(message)).ok, false, message.type);
});

test('[08 第 9.2 节] 取值表：握手失败码、starting 的先后、两个时限', () => {
  assert.deepEqual(STARTING_PHASES, ['opening_journal', 'assembling', 'recovering', 'listening']);
  assert.deepEqual(
    HANDSHAKE_FAILURES,
    ['bad_arguments', 'boot_secret_missing', 'data_dir_locked', 'journal_unavailable', 'port_unavailable', 'assembly_invalid', 'internal'],
  );
  assert.equal(BOOT_TIMEOUT_MS, 5000);
  assert.equal(STARTING_STALL_MS, 30000);
  for (const code of HANDSHAKE_FAILURES) assert.equal(parseServiceToShellLine(JSON.stringify({ type: 'failed', code, message: 'm' })).ok, true, code);
  for (const phase of STARTING_PHASES) assert.equal(parseServiceToShellLine(JSON.stringify({ type: 'starting', phase })).ok, true, phase);
});

test('[08 第 9.2 节] 不是 JSON、不是对象、带 __proto__：都当作问题返回，不抛错', () => {
  for (const line of ['', 'not json', '[]', '"boot"', 'null', '{"type":"stop","reason":"user","__proto__":{}}']) {
    assert.equal(parseShellToServiceLine(line).ok, false, line);
    assert.equal(parseServiceToShellLine(line).ok, false, line);
  }
});

test('[10 SR-30] 校验失败的问题里不复述口令', () => {
  const bad = parseShellToServiceLine(JSON.stringify({ type: 'boot', v: 1, bootSecret: `${BOOT_SECRET}x` }));
  assert.equal(bad.ok, false);
  assert.ok(!JSON.stringify(bad).includes(BODY));
  const badUrl = parseServiceToShellLine(JSON.stringify({ type: 'ready', v: 1, apiVersion: 1, port: 1, pid: 1, mode: 'desktop', startedAt: 0, loginUrl: OTHER_CODE }));
  assert.equal(badUrl.ok, false);
  assert.ok(!JSON.stringify(badUrl).includes(OTHER_CODE));
});

shellCase('没有 type', { v: 1, bootSecret: BOOT_SECRET });
shellCase('不认识的 type', { type: 'restart' });
shellCase('boot：口令太短', { type: 'boot', v: 1, bootSecret: 'lgc_FAKE-short' });
shellCase('boot：口令前缀不对', { type: 'boot', v: 1, bootSecret: `ses_${BODY}` });
shellCase('boot：v 不是 1', { type: 'boot', v: 2, bootSecret: BOOT_SECRET });
shellCase('boot：多出字段', { type: 'boot', v: 1, bootSecret: BOOT_SECRET, extra: true });
shellCase('mint_login_code：id 是小数', { type: 'mint_login_code', id: 1.5 });
shellCase('mint_login_code：id 是负数', { type: 'mint_login_code', id: -1 });
shellCase('mint_login_code：holder 不认识', { type: 'mint_login_code', id: 1, holder: 'phone' });
shellCase('mint_login_code：ttlSec 为 0', { type: 'mint_login_code', id: 1, ttlSec: 0 });
shellCase('stop：reason 不认识', { type: 'stop', reason: 'crash' });
shellCase('stop：graceMs 为负', { type: 'stop', reason: 'user', graceMs: -1 });
shellCase('owner_confirm_result：decision 不认识', { type: 'owner_confirm_result', id: 'oc-1', decision: 'maybe' });
shellCase('owner_confirm_result：id 是数', { type: 'owner_confirm_result', id: 1, decision: 'confirmed' });
shellCase('owner_confirm_result：不带 confirmId，确认标识就是请求的 id（02 第 14 节；Z-455）', { type: 'owner_confirm_result', id: 'oc-1', decision: 'declined', confirmId: 'oc-1' });
shellCase('owner_confirm_result：folders 已去掉（02 第 8.2 节，Z-247）', { type: 'owner_confirm_result', id: 'oc-1', decision: 'confirmed', folders: [] });
shellCase('folder_picked：缺 paths', { type: 'folder_picked', id: 1 });
shellCase('folder_picked：paths 里有非字符串', { type: 'folder_picked', id: 1, paths: [1] });
shellCase('helper_started：缺 ok', { type: 'helper_started', id: 1 });
shellCase('helper_started：pid 为 0', { type: 'helper_started', id: 1, ok: true, pid: 0 });

serviceCase('starting：phase 不认识', { type: 'starting', phase: 'warming_up' });
serviceCase('ready：端口为 0', { type: 'ready', v: 1, apiVersion: 1, port: 0, pid: 1, mode: 'desktop', startedAt: 0 });
serviceCase('ready：端口超过 65535', { type: 'ready', v: 1, apiVersion: 1, port: 65536, pid: 1, mode: 'desktop', startedAt: 0 });
serviceCase('ready：mode 不认识', { type: 'ready', v: 1, apiVersion: 1, port: 1, pid: 1, mode: 'server', startedAt: 0 });
serviceCase('ready：desktop 模式不该有 loginUrl（08 第 9.4 节）', { type: 'ready', v: 1, apiVersion: 1, port: 52311, pid: 1, mode: 'desktop', startedAt: 0, loginUrl: `http://127.0.0.1:52311/#login=${OTHER_CODE}` });
serviceCase('ready：loginUrl 的端口与 port 不一致', { type: 'ready', v: 1, apiVersion: 1, port: 52311, pid: 1, mode: 'standalone', startedAt: 0, loginUrl: `http://127.0.0.1:52312/#login=${OTHER_CODE}` });
serviceCase('ready：loginUrl 不是回环地址', { type: 'ready', v: 1, apiVersion: 1, port: 52311, pid: 1, mode: 'standalone', startedAt: 0, loginUrl: `http://192.168.1.2:52311/#login=${OTHER_CODE}` });
serviceCase('login_code：code 格式不对', { type: 'login_code', id: 1, code: 'lgc_FAKE-short', expiresAt: 1 });
serviceCase('failed：码不认识', { type: 'failed', code: 'oops', message: 'm' });
serviceCase('failed：缺 message', { type: 'failed', code: 'internal' });
serviceCase('stopping：reason 不认识', { type: 'stopping', reason: 'crash' });
serviceCase('owner_confirm：level 不认识', { type: 'owner_confirm', id: 'oc-1', title: 't', body: ['b'], level: 'low', expiresAt: 1 });
serviceCase('owner_confirm：body 不是数组', { type: 'owner_confirm', id: 'oc-1', title: 't', body: 'b', level: 'high', expiresAt: 1 });
serviceCase('owner_confirm：id 是数', { type: 'owner_confirm', id: 1, title: 't', body: ['b'], level: 'high', expiresAt: 1 });
serviceCase('owner_confirm：pickFolders 已去掉（02 第 8.2 节，Z-247）', { type: 'owner_confirm', id: 'oc-1', title: 't', body: ['b'], level: 'high', pickFolders: [], expiresAt: 1 });
serviceCase('components：报告缺 assembly', { type: 'components', report: { components: [] } });
serviceCase('pick_folder：缺 multiple', { type: 'pick_folder', id: 1, purpose: 'workspace' });
serviceCase('start_helper：口令为空', { type: 'start_helper', id: 1, port: 1, secret: '' });

test('[01 第 6.5 节] 写入失败即停：码 journal_write_failed、退出码 74，外壳靠它们认；failed 消息接受这个码', () => {
  assert.deepEqual(JOURNAL_WRITE_FAILED, { code: 'journal_write_failed', exitCode: 74 });
  const line = encodePipeLine({ type: 'failed', code: JOURNAL_WRITE_FAILED.code, message: '磁盘已满' });
  assert.equal(parseServiceToShellLine(line.trimEnd()).ok, true);
});

test('[08 第 9.2 节] 授权实验有结论之前，外壳对 start_helper 一律回 ok:false，error 是“unsupported”', () => {
  assert.equal(HELPER_UNSUPPORTED_ERROR, 'unsupported');
});

test('[08 第 6.4 节] 选文件夹最长挂 5 分钟：网关和内核用同一个时限', () => {
  assert.equal(PICK_FOLDER_HOLD_MS, 5 * 60 * 1000);
});
