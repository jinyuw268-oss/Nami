import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideSecretText, FREE_TEXT_COMMANDS, judgeFreeTextRoutes, judgeSecretTextUi, ROUTE_PASSED, UI_PASSED, type RouteProbe,
} from '../../accept/judge/secret-text.js';

const SECRET = 'FAKE-judge-sample';
const MESSAGE = 'msg_01ARZ3NDEKTSV4RRFFQ69G5F10';
const EVENTS = JSON.stringify([{ seq: 1, type: 'task.completed', data: {} }]);
const UI_OK = '✔ 把已保存的密钥贴进“交代新任务”\n✔ 回答框里写了已保存的密钥\nTEST-UI PASS files=1 tests=2 pass=2 fail=0 report=r\n';

function rejected(route: string): RouteProbe {
  return {
    route, status: 422,
    text: JSON.stringify({ error: { code: 'secret_in_text', message: '你写的文字里有已保存的密钥，没有受理', details: { field: 'body' } } }),
  };
}

function allProbes(): RouteProbe[] {
  return FREE_TEXT_COMMANDS.map((route) => rejected(route));
}

test('[ST-1.5] 七条自由文字命令都拒收、界面两条都过：整条通过', () => {
  assert.deepEqual(judgeFreeTextRoutes({ probes: allProbes(), secret: SECRET, messageId: MESSAGE, eventsText: EVENTS }), []);
  assert.deepEqual(judgeSecretTextUi({ code: 0, output: UI_OK }), []);
  assert.deepEqual(decideSecretText([], [], UI_OK), { status: 'pass', notes: [ROUTE_PASSED, UI_PASSED] });
});

test('[ST-1.5] 没查 schedule.save、plan.revise：整条没运行，写明缺哪几条', () => {
  const probes = allProbes().filter((probe) => probe.route !== 'schedule.save' && probe.route !== 'plan.revise');
  const route = judgeFreeTextRoutes({ probes, secret: SECRET, messageId: MESSAGE, eventsText: EVENTS });
  assert.match(route.join('；'), /没查 schedule.save.*没查 plan.revise/);
  const decided = decideSecretText(route, [], UI_OK);
  assert.equal(decided.status, 'not_run');
  assert.match(decided.notes.join('；'), /界面那一半通过.*没查 schedule.save.*没查 plan.revise/s);
});

test('[ST-1.5] 命令回了别的状态、回应或记录里有原值、留下消息：不通过', () => {
  const wrong = allProbes().map((probe) => probe.route === 'task.create' ? { ...probe, status: 200, text: '{}' } : probe);
  assert.match(judgeFreeTextRoutes({ probes: wrong, secret: SECRET, messageId: MESSAGE, eventsText: EVENTS }).join('；'), /task.create 回了 200，要 422/);
  const echoed = allProbes().map((probe) => probe.route === 'memory.update' ? { ...probe, text: `${probe.text}${SECRET}` } : probe);
  assert.match(judgeFreeTextRoutes({ probes: echoed, secret: SECRET, messageId: MESSAGE, eventsText: EVENTS }).join('；'), /memory.update 的回应里出现了密钥原值/);
  assert.match(judgeFreeTextRoutes({ probes: allProbes(), secret: SECRET, messageId: MESSAGE, eventsText: `${EVENTS}${SECRET}` }).join('；'), /执行记录里出现了密钥原值/);
  assert.match(judgeFreeTextRoutes({ probes: allProbes(), secret: SECRET, messageId: MESSAGE, eventsText: `${EVENTS}${MESSAGE}` }).join('；'), /留下了这条消息/);
  assert.equal(decideSecretText(['task.create 回了 200，要 422'], [], UI_OK).status, 'fail');
});

test('[ST-1.5] 界面没跑完、条数不是两条、总结失败：没跑完的记没运行，失败的记不通过', () => {
  assert.equal(decideSecretText([], judgeSecretTextUi({ code: 1, output: '' }), '').status, 'not_run');
  const one = '✔ 交代新任务\nTEST-UI PASS files=1 tests=1 pass=1 fail=0 report=r\n';
  const short = judgeSecretTextUi({ code: 0, output: one });
  assert.match(short.join('；'), /要恰好两条/);
  assert.equal(decideSecretText([], short, one).status, 'not_run');
  const failed = '失败：[ST-1.5] 回答框\nTEST-UI FAIL files=1 tests=2 pass=1 fail=1 report=r\n';
  assert.equal(decideSecretText([], judgeSecretTextUi({ code: 1, output: failed }), failed).status, 'fail');
});
