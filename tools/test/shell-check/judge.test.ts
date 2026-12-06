import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeEnvI } from '../../shell-check/env-i.js';
import { judgeCspViolations, judgeExternalLinks, judgeSessionMemory, judgeWindowLoaded } from '../../shell-check/judge.js';
import { exitCodeOf, outcomeOf, describeOutcome } from '../../shell-check/outcome.js';
import { judgeRestart } from '../../shell-check/restart.js';
import { loginCodeIn, tokenIn } from '../../shell-check/session-memory.js';
import type { LogEvent } from '../../shell-check/shell-log.js';
import { judgeSmokeWindow, type SmokeWindowObservation } from '../../shell-check/smoke-window.js';
import { judgeWriteFailure } from '../../shell-check/write-failure.js';

const ready = (pid: number, at = 0): LogEvent => ({ kind: 'ready', at, port: 5000 + pid, pid });
const killedExit = (): LogEvent => ({ kind: 'exit', at: 0, code: null, signal: 'SIGKILL' });
const restart = (delayMs: number): LogEvent => ({ kind: 'restart', at: 0, reason: 'x', delayMs });
const GOOD_RESTART: LogEvent[] = [ready(1), killedExit(), restart(1000), ready(2), killedExit(), restart(2000), ready(3), killedExit(), restart(4000), ready(4)];

test('[P1-24] 内存会话：分区持久、或 userData 里有这个分区的存储，都是问题；读不到也是问题', () => {
  assert.deepEqual(judgeSessionMemory({ partitionPersistent: false, userDataFiles: ['Local State', 'Partitions'] }), []);
  assert.ok(judgeSessionMemory({ partitionPersistent: true, userDataFiles: [] })[0]?.includes('持久'));
  assert.equal(judgeSessionMemory({ partitionPersistent: undefined, userDataFiles: [] }).length, 1);
  const stored = judgeSessionMemory({ partitionPersistent: false, userDataFiles: ['Partitions/product-window/Local Storage/leveldb/000003.log'] });
  assert.ok(stored[0]?.includes('Local Storage'));
  assert.deepEqual(judgeSessionMemory({ partitionPersistent: false, userDataFiles: ['Partitions/other/Local Storage/x'] }), []);
});

test('[P1-24] 外部链接：按钮、默认键、回取消后不交给系统浏览器、非网页地址不弹框，缺一不可', () => {
  const dialog = { buttons: ['打开', '取消'], defaultId: 1, detail: '要用系统浏览器打开下面的地址吗？\n\nhttp://nav-test.invalid/' };
  assert.deepEqual(judgeExternalLinks({ dialogs: [dialog], openedExternally: [], dialogsForNonWeb: 0 }), []);
  assert.equal(judgeExternalLinks({ dialogs: [], openedExternally: [], dialogsForNonWeb: 0 }).length, 1);
  assert.ok(judgeExternalLinks({ dialogs: [{ ...dialog, defaultId: 0 }], openedExternally: [], dialogsForNonWeb: 0 })[0]?.includes('默认按钮'));
  assert.ok(judgeExternalLinks({ dialogs: [{ ...dialog, buttons: ['确定'] }], openedExternally: [], dialogsForNonWeb: 0 })[0]?.includes('按钮'));
  assert.ok(judgeExternalLinks({ dialogs: [dialog], openedExternally: ['openExternal:http://x'], dialogsForNonWeb: 0 })[0]?.includes('系统浏览器'));
  assert.ok(judgeExternalLinks({ dialogs: [dialog], openedExternally: [], dialogsForNonWeb: 1 })[0]?.includes('不是网页'));
});

test('[P1-24] 窗口停在本机服务上：别的来源或读不出地址都不过', () => {
  assert.deepEqual(judgeWindowLoaded({ serviceOrigin: 'http://127.0.0.1:5000', url: 'http://127.0.0.1:5000/#x' }), []);
  assert.equal(judgeWindowLoaded({ serviceOrigin: 'http://127.0.0.1:5000', url: 'http://evil.invalid/' }).length, 1);
  assert.equal(judgeWindowLoaded({ serviceOrigin: 'http://127.0.0.1:5000', url: '' }).length, 1);
});

test('[P1-24] kill -9 重启：1、2、4 秒、换新进程、没停下、旧进程都没了才过', () => {
  const observation = { events: GOOD_RESTART, killed: [1, 2, 3], aliveAfter: [] };
  assert.deepEqual(judgeRestart(observation), []);
  const flat = GOOD_RESTART.map((event) => (event.kind === 'restart' ? restart(1000) : event));
  assert.ok(judgeRestart({ ...observation, events: flat }).some((problem) => problem.includes('第 2 次重启的间隔')));
  assert.ok(judgeRestart({ ...observation, events: [...GOOD_RESTART, { kind: 'halted', at: 0, failures: 5 }] }).some((problem) => problem.includes('停下来')));
  assert.ok(judgeRestart({ ...observation, aliveAfter: [2] }).some((problem) => problem.includes('还活着')));
  assert.ok(judgeRestart({ ...observation, events: GOOD_RESTART.slice(0, 6) }).some((problem) => problem.includes('应当就绪')));
  assert.ok(judgeRestart({ ...observation, events: [...GOOD_RESTART, ready(4)] }).some((problem) => problem.includes('出现了两次')));
});

test('[P1-24] env -i：就绪、没有重启、GET / 是 200', () => {
  assert.deepEqual(judgeEnvI({ events: [ready(1)], rootStatus: 200 }), []);
  assert.equal(judgeEnvI({ events: [], rootStatus: 0 }).length, 2);
  assert.ok(judgeEnvI({ events: [ready(1), restart(1000)], rootStatus: 200 })[0]?.includes('起了又退'));
  assert.ok(judgeEnvI({ events: [ready(1)], rootStatus: 404 })[0]?.includes('404'));
});

test('[P1-24] 写入失败：74 退出、不重启、提示框按钮和默认键、只弹一次', () => {
  const events: LogEvent[] = [ready(1), { kind: 'exit', at: 0, code: 74, signal: null }, { kind: 'write_failed', at: 0 }];
  const alert = { buttons: ['重新启动', '退出'], defaultId: 0, detail: '本机服务写不进数据目录（磁盘满了…）' };
  assert.deepEqual(judgeWriteFailure({ events, dialogs: [alert] }), []);
  assert.ok(judgeWriteFailure({ events: [...events, restart(1000), ready(2)], dialogs: [alert] }).some((problem) => problem.includes('又自动重启')));
  assert.ok(judgeWriteFailure({ events, dialogs: [] }).some((problem) => problem.includes('没有弹出')));
  assert.ok(judgeWriteFailure({ events, dialogs: [{ ...alert, defaultId: 1 }] }).some((problem) => problem.includes('默认按钮')));
  assert.ok(judgeWriteFailure({ events: [ready(1)], dialogs: [alert] }).length >= 2);
  assert.ok(judgeWriteFailure({ events, dialogs: [alert, alert] }).some((problem) => problem.includes('2 次')));
});

const SMOKE_OK: SmokeWindowObservation = {
  origin: 'http://127.0.0.1:5001',
  windowUrl: 'http://127.0.0.1:5001/',
  responses: [{ path: '/api/v1/session', method: 'POST', status: 200 }, { path: '/api/v1/service/info', method: 'GET', status: 200 }],
  events: [ready(1), { kind: 'exit', at: 0, code: 0, signal: null }],
  quitMs: 800,
  leftover: [],
};

test('[P1-24] 冒烟窗口：换会话成功、接口无错、app.quit 后 0 退出、无残留才过', () => {
  assert.deepEqual(judgeSmokeWindow(SMOKE_OK), []);
  assert.ok(judgeSmokeWindow({ ...SMOKE_OK, windowUrl: 'http://evil.invalid/' })[0]?.includes('本机服务'));
  assert.ok(judgeSmokeWindow({ ...SMOKE_OK, responses: [] }).length >= 2);
  assert.ok(judgeSmokeWindow({ ...SMOKE_OK, responses: [...SMOKE_OK.responses, { path: '/api/v1/x', method: 'GET', status: 500 }] })[0]?.includes('失败'));
  assert.ok(judgeSmokeWindow({ ...SMOKE_OK, quitMs: undefined }).some((problem) => problem.includes('没有退出')));
  assert.ok(judgeSmokeWindow({ ...SMOKE_OK, events: [ready(1), { kind: 'exit', at: 0, code: 1, signal: null }] }).some((problem) => problem.includes('退出码 0')));
  assert.ok(judgeSmokeWindow({ ...SMOKE_OK, leftover: [9] }).some((problem) => problem.includes('活着')));
});

test('[P1-24] 抓取：只从换会话的请求体和响应里取登录码、令牌，长度不到 8 的不要', () => {
  assert.equal(loginCodeIn('{"loginCode":"lgc_abcdefgh12345678"}'), 'lgc_abcdefgh12345678');
  assert.equal(loginCodeIn('{"loginCode":"short"}'), undefined);
  assert.equal(loginCodeIn(null), undefined);
  assert.equal(tokenIn('{"sessionId":"ssn_1","token":"ses_zzzzzzzzzzzz","holder":"window"}'), 'ses_zzzzzzzzzzzz');
  assert.equal(tokenIn('{}'), undefined);
});

test('[P1-24] 结果三态：有问题 fail、只有没做的 incomplete、都没有 pass；退出码 1 > 4 > 0；输出末行是 名字 加 状态', () => {
  assert.equal(outcomeOf('a', ['坏']).status, 'fail');
  assert.equal(outcomeOf('a', [], ['没做']).status, 'incomplete');
  assert.equal(outcomeOf('a', []).status, 'pass');
  assert.equal(exitCodeOf([outcomeOf('a', []), outcomeOf('b', [], ['x'])]), 4);
  assert.equal(exitCodeOf([outcomeOf('a', ['坏']), outcomeOf('b', [], ['x'])]), 1);
  assert.equal(exitCodeOf([outcomeOf('a', [])]), 0);
  assert.equal(describeOutcome(outcomeOf('page', [], ['没做'])).at(-1), 'page INCOMPLETE');
});

test('[Z-487] 页面没有报内容安全策略违规：报告和控制台都没有才过；有就报前几条；读不到算一条问题', () => {
  assert.deepEqual(judgeCspViolations({ reports: [], console: [] }), []);
  const found = judgeCspViolations({ reports: ['style-src-elem inline', 'style-src-elem inline'], console: ['Refused to apply inline style because it violates the following Content Security Policy directive'] });
  assert.equal(found.length, 1);
  assert.match(found[0] ?? '', /报了 2 条内容安全策略违规：style-src-elem inline；Refused/);
  assert.match(judgeCspViolations({ reports: undefined, console: [] }).join(), /读不到/);
});
