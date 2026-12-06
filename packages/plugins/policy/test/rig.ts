// Engine testing shared devices: memory execution records, false clocks, determination view taking 05 Section 14, 2 examples.
import assert from 'node:assert/strict';
import { coreEventCatalog, type ActorRef, type ApprovalId, type EventEnvelope } from '@product/protocol';
import type { ApprovalOutcome, PolicyEngine, PolicyInput, Reviewer } from '@product/contracts';
import { createWorldProjection, type WorldState } from '@product/projection';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import { createPolicyEngine, type ApprovalState, type PolicyDeps } from '../src/index.js';
import { loadCases } from './cases.js';

export const CASES = loadCases();
export const DESKTOP: ActorRef = { kind: 'user' };
export const PHONE: ActorRef = { kind: 'user', deviceId: 'dev_00000000000000000000000001' };
export const DAY = 24 * 60 * 60 * 1000;

export type WorldJournal = MemoryJournal<WorldState>;

export interface Rig { engine: PolicyEngine<ApprovalState>; journal: WorldJournal; clock: FakeClock; ids: SeededIds }

/** Execute tape obtained while the plugin is running B; engine reading and approval, authorization and slot.*/
export function worldJournal(clock: FakeClock, seed: number): WorldJournal {
  return new MemoryJournal({
    clock, ids: new SeededIds({ seed, clock }), catalog: coreEventCatalog, source: { plugin: 'builtin.policy', version: '0.0.0' }, projection: createWorldProjection(),
  });
}

export function rig(opts: { reviewer?: Reviewer; plan?: PolicyDeps['plan'] } = {}): Rig {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 7, clock });
  const journal = worldJournal(clock, 7);
  const view = CASES.get('05 第 14 节第 2 条')?.view;
  assert.ok(view);
  const { mode: _mode, ceiling, grants: _grants, onceApprovals: _once, settings: _settings, ...base } = view;
  const engine = createPolicyEngine({
    journal, ids, clock, base: () => base, agents: { ceiling: () => ceiling, lead: () => undefined }, ...(opts.reviewer === undefined ? {} : { reviewer: opts.reviewer }),
    ...(opts.plan === undefined ? {} : { plan: opts.plan }),
  });
  return { engine, journal, clock, ids };
}

export function input(name: string): PolicyInput {
  const found = CASES.get(name);
  assert.ok(found, name);
  return found.input;
}

export async function events(journal: WorldJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({})) out.push(e);
  return out;
}

export async function asked(r: Pick<Rig, 'engine' | 'journal' | 'clock'>, name: string): Promise<{ approvalId: ApprovalId; outcome: Promise<ApprovalOutcome> }> {
  const judged = await r.engine.judge(input(name));
  assert.ok(judged.approvalId !== undefined && judged.outcome !== undefined, `${name} 应当要问`);
  return { approvalId: judged.approvalId, outcome: judged.outcome };
}

