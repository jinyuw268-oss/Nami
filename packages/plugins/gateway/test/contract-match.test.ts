// protocol Copying Online Formats and contracts The type in is consistent (protocol I can't rely on it.contracts It's only checked in a package on both sides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CreateRootTaskInput, TeamTemplateEntry } from '@product/contracts';
import type { BudgetInput, CommandMap, QueryMap, SettingsSetParams, TaskId } from '@product/protocol';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

test('task.create 的参数正好是 { taskId } 加 04b 的 CreateRootTaskInput', () => {
  const same: Same<CommandMap['task.create']['params'], { taskId: TaskId } & CreateRootTaskInput> = true;
  assert.equal(same, true);
});

test('设置 budget.default 的取值正好是 03 的 BudgetInput 或 null', () => {
  const same: Same<Extract<SettingsSetParams, { key: 'budget.default' }>['value'], BudgetInput | null> = true;
  assert.equal(same, true);
});

test('team.list 的响应正好是 04b 的 TeamTemplateEntry[]', () => {
  const same: Same<QueryMap['team.list']['result'], TeamTemplateEntry[]> = true;
  assert.equal(same, true);
});
