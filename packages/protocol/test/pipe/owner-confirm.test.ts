import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OWNER_CONFIRM_KINDS, OWNER_CONFIRM_KIND_NAMES, OWNER_CONFIRM_TTL_MS, ownerConfirmKind, ownerConfirmResult, OWNER_CONFIRM_TERMINAL_WORD,
  type OwnerConfirmKind,
} from '../../src/index.js';

// 08 Section 7.5 (Presentation)e52b445) and 02 Section 8.1: only three are left to go through this channel; the remaining seven (installation, unmounting, trust, authorization, recall, two tactical orders) have been deleted.
const EXPECTED_KINDS: readonly OwnerConfirmKind[] = ['replace_slot', 'accept_assembly', 'journal_clear_all'];
const DELETED_KINDS = ['install', 'uninstall', 'set_trust', 'grant', 'revoke', 'policy_full_access', 'policy_reviewer'];

test('[02 第 8.1 节] 种类表：名字表与内容表一一对应，没有重名', () => {
  assert.equal(new Set(OWNER_CONFIRM_KIND_NAMES).size, OWNER_CONFIRM_KIND_NAMES.length);
  assert.deepEqual([...Object.keys(OWNER_CONFIRM_KINDS)].sort(), [...OWNER_CONFIRM_KIND_NAMES].sort());
});

test('[08 第 7.5 节] 种类表：只有三种，删掉的七种不再被认', () => {
  assert.deepEqual([...OWNER_CONFIRM_KIND_NAMES], EXPECTED_KINDS);
  for (const name of DELETED_KINDS) assert.equal(ownerConfirmKind.check(name).ok, false, name);
});

test('[08 第 7.5 节] 清空全部历史：级别 highest，对应 journal.clearAll；换位置、认可装配的级别由调用方给', () => {
  assert.equal(OWNER_CONFIRM_KINDS.journal_clear_all.level, 'highest');
  assert.equal(OWNER_CONFIRM_KINDS.journal_clear_all.command, 'journal.clearAll');
  assert.deepEqual([OWNER_CONFIRM_KINDS.replace_slot.command, OWNER_CONFIRM_KINDS.replace_slot.level], ['assembly.replaceSlot', 'by_caller']);
  assert.deepEqual([OWNER_CONFIRM_KINDS.accept_assembly.command, OWNER_CONFIRM_KINDS.accept_assembly.level], ['assembly.accept', 'by_caller']);
});

test('[08 第 7.5 节] 每一种都写明对应的命令和依据', () => {
  for (const name of OWNER_CONFIRM_KIND_NAMES) {
    const entry = OWNER_CONFIRM_KINDS[name];
    assert.ok(entry.command.length > 0, name);
    assert.ok(entry.basis.length > 0, name);
  }
});

test('[08 第 7.5 节] 单独运行时终端里要输入的字固定是“确认”', () => {
  assert.equal(OWNER_CONFIRM_TERMINAL_WORD, '确认');
});

test('[02 第 8.2 节] owner_confirm_result 的 decision 四种都认：confirmed、declined、expired、busy（已有对话框时回 busy）', () => {
  for (const decision of ['confirmed', 'declined', 'expired', 'busy']) {
    assert.equal(ownerConfirmResult.check({ type: 'owner_confirm_result', id: 'oc-1', decision }).ok, true, decision);
  }
  assert.equal(ownerConfirmResult.check({ type: 'owner_confirm_result', id: 'oc-1', decision: 'Busy' }).ok, false);
});

test('[02 第 14 节] ownerConfirmKind 只认表里的名字', () => {
  for (const name of OWNER_CONFIRM_KIND_NAMES) assert.equal(ownerConfirmKind.check(name).ok, true, name);
  for (const bad of ['', 'clear_all', 'JOURNAL_CLEAR_ALL', 1, null]) assert.equal(ownerConfirmKind.check(bad).ok, false, String(bad));
});

test('[02 第 8.2 节] 本人确认 5 分钟没人回答就作废', () => {
  assert.equal(OWNER_CONFIRM_TTL_MS, 5 * 60 * 1000);
});
