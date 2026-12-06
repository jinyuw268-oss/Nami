import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ACTION_CATEGORIES, ACTION_CATEGORY_LABELS, CORE_EVENT_SPECS, EVENT_TYPE_LABELS, GRANT_SCOPES, grantScope, RECOGNITION_LABELS, RECOGNITIONS, RULE_CODE_LABELS, RULE_CODES,
} from '../src/index.js';

test('[CR-03] 审批范围的取值表照 05 第 6.1 节：once、task、always，与校验规则同一份', () => {
  assert.deepEqual([...GRANT_SCOPES], ['once', 'task', 'always']);
  assert.ok(Object.isFrozen(GRANT_SCOPES));
  for (const scope of GRANT_SCOPES) assert.ok(grantScope.check(scope).ok, scope);
  assert.equal(grantScope.check('forever').ok, false);
});

test('[CR-03] 三张中文名称表覆盖全部取值（36、6、29 个），键与取值表逐个对上，名字不空、不重名，表冻结（05 第 3.3 节 Z-373）', () => {
  const tables: [string, readonly string[], Readonly<Record<string, string>>][] = [
    ['ActionCategory', ACTION_CATEGORIES, ACTION_CATEGORY_LABELS], ['Recognition', RECOGNITIONS, RECOGNITION_LABELS], ['RuleCode', RULE_CODES, RULE_CODE_LABELS],
  ];
  assert.deepEqual(tables.map(([, values]) => values.length), [36, 6, 29]);
  for (const [name, values, labels] of tables) {
    assert.ok(Object.isFrozen(labels), name);
    assert.deepEqual(Object.keys(labels).sort(), [...values].sort(), name);
    for (const value of values) assert.ok((labels[value] ?? '').length > 0, `${name} ${value}`);
    assert.equal(new Set(Object.values(labels)).size, values.length, `${name} 有重名`);
  }
});

test('[CR-03] 名字照 05 第 3.3 节的三张表逐字（抽查各表的首尾与原来就有的几项）', () => {
  assert.equal(ACTION_CATEGORY_LABELS.collab, '协作');
  assert.equal(ACTION_CATEGORY_LABELS.fs_outside, '工作文件夹外的写删');
  assert.equal(ACTION_CATEGORY_LABELS.desktop_app, '操作未授权的软件');
  assert.equal(ACTION_CATEGORY_LABELS.unknown, '认不出的动作');
  assert.equal(RECOGNITION_LABELS.fact, '按参数算出');
  assert.equal(RECOGNITION_LABELS.signal, '页面或软件上的提示（未核实）');
  assert.equal(RECOGNITION_LABELS.none, '认不出');
  assert.equal(RULE_CODE_LABELS['C-40.1'], '工作文件夹外的写删');
  assert.equal(RULE_CODE_LABELS['C-40.3'], '联网、下载和安装');
  assert.equal(RULE_CODE_LABELS.outward_app, '对外先问的软件');
  assert.equal(RULE_CODE_LABELS['hardening.outward'], '加固：完全放开下对外动作也问');
  assert.equal(RULE_CODE_LABELS.budget, '预算到上限');
});

test('[CR-03] 事件类型的中文名表覆盖核心目录里的全部 158 种类型，键与 CORE_EVENT_SPECS 逐个对上，名字不空、不重名，表冻结（01 第 3 节“中文名”一列，Z-400）', () => {
  const types = CORE_EVENT_SPECS.map((spec) => spec.type);
  assert.equal(types.length, 158);
  assert.ok(Object.isFrozen(EVENT_TYPE_LABELS));
  assert.deepEqual(Object.keys(EVENT_TYPE_LABELS).sort(), [...types].sort());
  const labels: Readonly<Record<string, string>> = EVENT_TYPE_LABELS;
  for (const type of types) assert.ok((labels[type] ?? '').length > 0, type);
  assert.equal(new Set(Object.values(EVENT_TYPE_LABELS)).size, types.length, '有重名');
  assert.equal(EVENT_TYPE_LABELS['service.started'], '本机服务已启动');
});

test('[CR-03] 同时上审批卡片和进 agentText 的名字不带称呼（05 第 3.3 节 Z-407）', () => {
  assert.equal(RULE_CODE_LABELS['C-41.payment'], '付款由本人完成');
  assert.equal(RULE_CODE_LABELS['allow.grant'], '已有授权');
  assert.equal(RULE_CODE_LABELS['allow.once'], '这一次已获批准');
  for (const table of [ACTION_CATEGORY_LABELS, RECOGNITION_LABELS, RULE_CODE_LABELS]) {
    for (const name of Object.values(table)) assert.doesNotMatch(name, /你/, name);
  }
});

test('[CR-03] 三张名称表的名字不带内部编号（C-数字、Z-数字、SR-、RR- 一类；05 第 3.3 节 Z-415）', () => {
  for (const table of [ACTION_CATEGORY_LABELS, RECOGNITION_LABELS, RULE_CODE_LABELS]) {
    for (const name of Object.values(table)) assert.doesNotMatch(name, /\b[A-Z]{1,3}-\d+|\b(?:SR|RR)-/, name);
  }
});
