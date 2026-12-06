// Section 5.1: When you confirm the program, policy Write for the website in the program.grant.created
// (kind: site, scope: task♪ TO THE WHOLE GROUP, origin: plan, cause Point plan.confirmed).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentId, EventEnvelope, Grant, PlanId, TaskId } from '@product/protocol';
import type { PlanFacts } from '../src/index.js';
import { SYSTEM } from '../src/core.js';
import { events, rig, type WorldJournal } from './rig.js';

const ORCH = { plugin: 'builtin.orchestrator', version: '0.0.0' } as const;
const LEAD: AgentId = 'agt_00000000000000000000000001';
const ROOT: TaskId = 'tsk_00000000000000000000000001';
const PLAN: PlanId = 'pln_00000000000000000000000001';

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function isGrant(event: EventEnvelope): event is EventEnvelope<'grant.created'> {
  return event.type === 'grant.created';
}

async function siteGrants(journal: WorldJournal): Promise<EventEnvelope<'grant.created'>[]> {
  return (await events(journal)).filter(isGrant);
}

test('确认方案：方案项网站写成本次任务内授权，重复的只一条，写不合法的跳过', async () => {
  const facts: PlanFacts = {
    leadAgentId: LEAD,
    rootTaskId: ROOT,
    items: [
      { itemId: 'i1', sites: ['Example.COM', '*.cdn.example.com', 'not a host'], layers: ['browser'] },
      { itemId: 'i2', sites: ['example.com'], layers: ['fs'] },
    ],
  };
  const { journal } = rig({
    plan: (id, revision) => (id === PLAN && revision === 1 ? facts : { missing: id === PLAN ? 'revision' : 'plan' }),
  });
  const [confirmed] = await journal.appendAs(ORCH, [{
    type: 'plan.confirmed', provenance: 'observed', actor: { kind: 'user' }, scope: {}, corr: PLAN,
    data: { planId: PLAN, revision: 1, by: 'user' },
  }]);
  assert.ok(confirmed !== undefined);
  await settle();

  const grants = await siteGrants(journal);
  const rules = grants.map((event) => {
    const grant: Grant = event.data;
    return grant.matcher.kind === 'site' ? { host: grant.matcher.rule.host, subdomains: grant.matcher.rule.subdomains } : undefined;
  });
  assert.deepEqual(rules, [
    { host: 'example.com', subdomains: false },
    { host: 'cdn.example.com', subdomains: true },
  ]);
  for (const event of grants) {
    assert.equal(event.cause, confirmed.seq);
    assert.equal(event.corr, PLAN);
    assert.deepEqual(event.actor, SYSTEM);
    assert.equal(event.data.kind, 'site');
    assert.equal(event.data.scope, 'task');
    assert.equal(event.data.rootTaskId, ROOT);
    assert.equal(event.data.appliesTo, 'team');
    assert.deepEqual(event.data.origin, { kind: 'plan', planId: PLAN, revision: 1 });
  }
});

test('主管开工后修订带上新网站：只补新的，已经授过的不重写', async () => {
  let revision = 1;
  const sites = ['example.com'];
  const { journal } = rig({
    plan: (id, rev) => {
      if (id !== PLAN) return { missing: 'plan' };
      if (rev !== revision) return { missing: 'revision' };
      return {
        leadAgentId: LEAD, rootTaskId: ROOT,
        items: [{ itemId: 'i1', sites: [...sites], layers: ['browser'] }],
      };
    },
  });
  await journal.appendAs(ORCH, [{
    type: 'plan.confirmed', provenance: 'observed', actor: { kind: 'user' }, scope: {}, corr: PLAN,
    data: { planId: PLAN, revision: 1, by: 'user' },
  }]);
  await settle();
  assert.equal((await siteGrants(journal)).length, 1);

  revision = 2;
  sites.push('other.test');
  await journal.appendAs(ORCH, [{
    type: 'plan.confirmed', provenance: 'observed', actor: { kind: 'user' }, scope: {}, corr: PLAN,
    data: { planId: PLAN, revision: 2, by: 'lead' },
  }]);
  await settle();
  const grants = await siteGrants(journal);
  assert.equal(grants.length, 2);
  const added = grants[1];
  assert.ok(added !== undefined && added.data.matcher.kind === 'site');
  assert.deepEqual(added.data.matcher.rule, { host: 'other.test', subdomains: false });
  assert.deepEqual(added.data.origin, { kind: 'plan', planId: PLAN, revision: 2 });
});
