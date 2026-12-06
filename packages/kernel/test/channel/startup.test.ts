import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HANDSHAKE_FAILURES, JOURNAL_WRITE_FAILED, STARTING_PHASES, type ComponentsReport, type RunMode, type ServiceToShell } from '@product/protocol';
import { loginUrl, StartupWriter } from '../../src/channel/startup.js';

const CODE = `lgc_FAKE-${'C'.repeat(38)}`;
const REPORT: ComponentsReport = { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } };
const READY = { apiVersion: 1, port: 52311, pid: 777, startedAt: 1_790_000_000_000 };

function rig(mode: RunMode): { writer: StartupWriter; sent: ServiceToShell[]; notices: string[] } {
  const sent: ServiceToShell[] = [];
  const notices: string[] = [];
  return { writer: new StartupWriter({ mode, send: (message) => sent.push(message), notice: (text) => notices.push(text) }), sent, notices };
}

test('[08 第 9.1 节] starting 按 opening_journal、assembling、recovering、listening 的先后写出，可以跳过某一段', () => {
  const { writer, sent } = rig('desktop');
  for (const phase of STARTING_PHASES) writer.starting(phase);
  assert.deepEqual(sent, STARTING_PHASES.map((phase) => ({ type: 'starting', phase })));
  const skipping = rig('desktop');
  skipping.writer.starting('assembling');
  skipping.writer.starting('listening');
  assert.equal(skipping.sent.length, 2);
});

test('[08 第 9.1 节] starting 不能倒退、不能重复，ready 之后不能再写（程序错误，抛出）', () => {
  const { writer } = rig('desktop');
  writer.starting('recovering');
  assert.throws(() => writer.starting('assembling'), /先后/);
  assert.throws(() => writer.starting('recovering'), /先后/);
  writer.ready(READY);
  assert.throws(() => writer.starting('listening'), /ready 之后/);
});

test('[08 第 9.1 节] 桌面的 ready：带端口、接口版本、进程号、模式，没有 loginUrl；不给第一个登录码', () => {
  const { writer, sent, notices } = rig('desktop');
  assert.equal(writer.ready(READY), undefined);
  assert.deepEqual(sent, [{ type: 'ready', v: 1, ...READY, mode: 'desktop' }]);
  assert.deepEqual(notices, []);
  assert.equal(writer.port, 52311);
  assert.throws(() => rig('desktop').writer.ready({ ...READY, firstLoginCode: CODE }), /桌面/);
});

test('[08 第 9.4 节] 单独运行的 ready：loginUrl 是回环地址加端口加登录码，同一个地址也打印给终端', () => {
  const { writer, sent, notices } = rig('standalone');
  const url = writer.ready({ ...READY, firstLoginCode: CODE });
  assert.equal(url, `http://127.0.0.1:52311/#login=${CODE}`);
  assert.equal(url, loginUrl(52311, CODE));
  assert.deepEqual(sent, [{ type: 'ready', v: 1, ...READY, mode: 'standalone', loginUrl: url }]);
  assert.deepEqual(notices, [`登录地址：${url}`]);
  assert.throws(() => rig('standalone').writer.ready(READY), /登录码/);
});

test('[08 第 9.2 节] ready 只写一次', () => {
  const { writer } = rig('desktop');
  writer.ready(READY);
  assert.throws(() => writer.ready(READY), /一次/);
});

test('[08 第 9.2 节] components 要在 ready 之后，装配变化时可以再发', () => {
  const { writer, sent } = rig('desktop');
  assert.throws(() => writer.components(REPORT), /ready/);
  writer.ready(READY);
  writer.components(REPORT);
  writer.components({ ...REPORT, assembly: { ...REPORT.assembly, drift: true } });
  assert.deepEqual(sent.map((message) => message.type), ['ready', 'components', 'components']);
});

test('[08 第 9.5 节] failed：握手失败的码任何时候都能写；journal_write_failed 允许在 ready 之后', () => {
  const { writer, sent } = rig('desktop');
  for (const code of HANDSHAKE_FAILURES) writer.failed(code, '原因');
  writer.ready(READY);
  writer.failed(JOURNAL_WRITE_FAILED.code, '磁盘已满');
  assert.equal(sent.filter((message) => message.type === 'failed').length, HANDSHAKE_FAILURES.length + 1);
});

test('[08 第 9.5 节] stopping 写出原因', () => {
  const { writer, sent } = rig('desktop');
  writer.stopping('signal');
  assert.deepEqual(sent, [{ type: 'stopping', reason: 'signal' }]);
});

test('[08 第 9.4 节] loginUrl：端口要是 1 到 65535 的整数', () => {
  assert.throws(() => loginUrl(0, CODE), RangeError);
  assert.throws(() => loginUrl(65536, CODE), RangeError);
  assert.throws(() => loginUrl(1.5, CODE), RangeError);
});
