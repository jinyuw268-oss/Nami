// The types of areas shared are verified in each of the different locations by the same rule (see table 2).shared.ts One.api/, and then click the G Line: The sub-missions are linked to each other, merged and unified.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETTINGS, SETTINGS_CHANGED_KEYS, coreEventCatalog, packId, type EventDraft, type EventType } from '../src/index.js';

function paths(type: EventType, data: unknown, producer: string, corr?: string): string[] {
  const draft: EventDraft = { type, provenance: 'observed', actor: { kind: 'system', module: 'test' }, scope: {}, data, ...(corr === undefined ? {} : { corr }) };
  const result = coreEventCatalog.checkDraft(draft, producer);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

test('[I-02] PackId（09 第 2.2 节）：builtin.<id> 或 local.<id>，<id> 是 1 至 40 个小写字母、数字、短横线', () => {
  for (const ok of ['builtin.deepseek', 'local.my-cat-2']) assert.equal(packId.check(ok).ok, true, ok);
  for (const bad of ['deepseek', 'builtin.DeepSeek', 'local.my cat', 'vendor.x', 'local.', `local.${'a'.repeat(41)}`]) assert.equal(packId.check(bad).ok, false, bad);
});

test('[I-02] PackId 在 avatar.pack_removed 里按 09 的规则查（agent.created、provider.configured 用同一个校验）', () => {
  assert.deepEqual(paths('avatar.pack_removed', { packId: 'local.My Cat', reason: 'user' }, 'avatars'), ['data.packId']);
  assert.deepEqual(paths('avatar.pack_removed', { packId: 'local.my-cat', reason: 'user' }, 'avatars'), []);
});

test('[I-02] Agent 的技能清单按 SkillId（04 第 2.1、9 节，就是技能名）查，与 skill.* 同一个规则', () => {
  const updated = (skills: unknown): string[] => paths('agent.updated', { agentId: 'agt_01J0000000000000000000000A', changes: { skills } }, 'orchestrator');
  assert.deepEqual(updated(['web-search', 'pdf']), []);
  assert.deepEqual(updated('all'), []);
  assert.notDeepEqual(updated(['Web Search']), []);
  assert.deepEqual(paths('skill.removed', { skillId: 'Web Search', source: 'installed' }, 'skills'), ['data.skillId']);
});

test('[I-02] settings.changed 的键就是 G 线 api/ 的 SETTINGS 表里的键（08 第 6.7 节），一个不多一个不少', () => {
  assert.deepEqual([...SETTINGS_CHANGED_KEYS].sort(), Object.keys(SETTINGS).sort());
  assert.deepEqual(paths('settings.changed', { key: 'lan.port', value: 8443 }, 'gateway'), []);
  assert.deepEqual(paths('settings.changed', { key: 'lan.unknown', value: 1 }, 'gateway'), ['data.key']);
});

test('[I-02] 监听种类、会话持有者、推送传输取 G 线 api/ 的取值', () => {
  assert.deepEqual(paths('api.listener_stopped', { listener: 'lan_tls', reason: 'user' }, 'gateway'), ['data.listener']);
  assert.deepEqual(paths('api.session_created', { sessionId: 'ssn_01J0000000000000000000000A', holder: 'phone', addr: '127.0.0.1' }, 'gateway'), ['data.holder']);
  assert.deepEqual(paths('device.connected', { deviceId: 'dev_01J0000000000000000000000A', transport: 'lan_plain', addr: '192.168.1.20' }, 'gateway'), ['data.transport']);
});

test('[I-02] 本人确认的用途只剩 02 第 8.1 节走本人确认通道的三种（Z-249）：policy_full_access、policy_reviewer 已去掉', () => {
  const declined = { confirmId: 'oc-1', title: '清空全部历史', decision: 'declined', via: 'shell_dialog', requestedBy: { kind: 'user' } };
  for (const purpose of ['replace_slot', 'accept_assembly', 'journal_clear_all']) assert.deepEqual(paths('service.owner_confirm_declined', { ...declined, purpose }, 'kernel'), [], purpose);
  for (const purpose of ['policy_full_access', 'policy_reviewer']) assert.deepEqual(paths('service.owner_confirm_declined', { ...declined, purpose }, 'kernel'), ['data.purpose'], purpose);
});
