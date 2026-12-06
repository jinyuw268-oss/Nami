// Part of the program card that can be calculated from the records (07 Section 5.3): the rows that are valid from the previous edition for managers.
// Permission preview is not here: it changes with the slot, is now taken from the status container. The model text is returned to display as it is, not read, not compared to content.
import type { EpochMs, EventEnvelope, PlanChange, PlanId, PlanItem, TextField } from '@product/protocol';
import type { PlanState, PlanStatus, WorldState } from '@product/projection';

export interface PlanFact {
  readonly type: 'plan.proposed' | 'plan.revised' | 'plan.confirmed';
  readonly ts: EpochMs;
  readonly revision: number;
  readonly by?: 'user' | 'template' | 'lead';
  readonly items?: readonly PlanItem[];
  readonly changes?: readonly PlanChange[];
  readonly reason?: TextField;
}

export interface PlanItemDiff {
  readonly itemId: string;
  readonly title: TextField;
  readonly mark: 'added' | 'removed' | 'changed' | 'same';
  readonly fields: readonly string[];
}

export interface LeadRevisionNote {
  readonly revision: number;
  readonly at: EpochMs;
  readonly added: number;
  readonly removed: number;
  readonly changed: number;
  readonly reason?: TextField;
}

const FIELD_ORDER = ['title', 'brief', 'assignee', 'layers', 'dependsOn', 'expectedOutputs', 'sites', 'provider'] as const;

function isProposed(event: EventEnvelope): event is EventEnvelope<'plan.proposed'> {
  return event.type === 'plan.proposed';
}
function isRevised(event: EventEnvelope): event is EventEnvelope<'plan.revised'> {
  return event.type === 'plan.revised';
}
function isConfirmed(event: EventEnvelope): event is EventEnvelope<'plan.confirmed'> {
  return event.type === 'plan.confirmed';
}

export function readPlanFacts(events: readonly EventEnvelope[]): PlanFact[] {
  const facts: PlanFact[] = [];
  for (const event of events) {
    if (isProposed(event)) facts.push({ type: event.type, ts: event.ts, revision: event.data.revision, items: event.data.items });
    else if (isRevised(event)) {
      facts.push({
        type: event.type, ts: event.ts, revision: event.data.revision, items: event.data.items, changes: event.data.changes,
        ...(event.data.reason === undefined ? {} : { reason: event.data.reason }),
      });
    } else if (isConfirmed(event)) facts.push({ type: event.type, ts: event.ts, revision: event.data.revision, by: event.data.by });
  }
  return facts;
}

/** String by value; model text is only the same and does not read.*/
function sameText(a: TextField, b: TextField): boolean {
  return a === b;
}

function sameList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function changedFields(before: PlanItem, after: PlanItem): string[] {
  return FIELD_ORDER.filter((field) => {
    if (field === 'title' || field === 'brief') return !sameText(before[field], after[field]);
    if (field === 'layers' || field === 'dependsOn' || field === 'sites') return !sameList(before[field], after[field]);
    if (field === 'provider') return before.provider !== after.provider;
    if (field === 'assignee') return !sameAssignee(before.assignee, after.assignee);
    return !sameOutputs(before.expectedOutputs, after.expectedOutputs);
  });
}

function sameAssignee(a: PlanItem['assignee'], b: PlanItem['assignee']): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'existing' && b.kind === 'existing') return a.agentId === b.agentId && sameModel(a.modelRef, b.modelRef);
  if (a.kind === 'new' && b.kind === 'new') {
    return a.slotKey === b.slotKey && sameText(a.name, b.name) && sameText(a.role.title, b.role.title) && sameText(a.role.duties, b.role.duties)
      && sameModel(a.modelRef, b.modelRef) && sameList(a.layers, b.layers);
  }
  return false;
}

function sameModel(a: { providerId: string; modelId: string } | undefined, b: { providerId: string; modelId: string } | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.providerId === b.providerId && a.modelId === b.modelId;
}

function sameOutputs(a: PlanItem['expectedOutputs'], b: PlanItem['expectedOutputs']): boolean {
  if (a.length !== b.length) return false;
  return a.every((left, index) => {
    const right = b[index];
    return right !== undefined && left.key === right.key && left.kind === right.kind && left.origin === right.origin
      && left.required === right.required && sameText(left.name, right.name);
  });
}

export function diffItems(before: readonly PlanItem[], after: readonly PlanItem[]): PlanItemDiff[] {
  const next = new Map(after.map((item) => [item.itemId, item]));
  const seen = new Set<string>();
  const rows: PlanItemDiff[] = [];
  for (const item of before) {
    seen.add(item.itemId);
    const now = next.get(item.itemId);
    if (now === undefined) rows.push({ itemId: item.itemId, title: item.title, mark: 'removed', fields: [] });
    else {
      const fields = changedFields(item, now);
      rows.push({ itemId: item.itemId, title: now.title, mark: fields.length === 0 ? 'same' : 'changed', fields });
    }
  }
  for (const item of after) if (!seen.has(item.itemId)) rows.push({ itemId: item.itemId, title: item.title, mark: 'added', fields: [] });
  return rows;
}

export function diffRevision(facts: readonly PlanFact[], revision: number): PlanItemDiff[] {
  const at = (n: number): readonly PlanItem[] | undefined => facts.find((fact) => fact.revision === n && fact.items !== undefined)?.items;
  const current = at(revision);
  if (current === undefined) return [];
  if (revision <= 1) return current.map((item) => ({ itemId: item.itemId, title: item.title, mark: 'same', fields: [] }));
  return diffItems(at(revision - 1) ?? [], current);
}

export function leadNotes(facts: readonly PlanFact[]): LeadRevisionNote[] {
  const revised = new Map(facts.filter((fact) => fact.type === 'plan.revised').map((fact) => [fact.revision, fact]));
  return facts.flatMap((fact) => {
    if (fact.type !== 'plan.confirmed' || fact.by !== 'lead') return [];
    const changes = revised.get(fact.revision)?.changes ?? [];
    const reason = revised.get(fact.revision)?.reason;
    return [{
      revision: fact.revision, at: fact.ts,
      added: changes.filter((change) => change.op === 'add').length,
      removed: changes.filter((change) => change.op === 'remove').length,
      changed: changes.filter((change) => change.op === 'update').length,
      ...(reason === undefined ? {} : { reason }),
    }];
  });
}

/** The option that this mission is looking at: it's open, it's closed... and it's sorted by the program logo.*/
export function planOf(world: WorldState, rootId: string): PlanState | undefined {
  const matches = Object.values(world.plans).filter((plan) => plan.rootTaskId === rootId);
  const open = matches.filter((plan) => plan.status.value === 'awaiting_confirmation' || plan.status.value === 'active');
  const pool = [...(open.length > 0 ? open : matches)].sort((a, b) => (a.planId < b.planId ? -1 : a.planId > b.planId ? 1 : 0));
  return pool[0];
}

export interface PlanPreviewClip { readonly itemId: string; readonly fields: readonly ('maxMode' | 'layers' | 'apps' | 'mcpServers')[] }

/** The preview and the difference when the card is on.preview No, it's not.ready Time clipped, sites It's empty, not the last time.*/
export interface PlanCardSlot {
  readonly watch: { readonly planId: PlanId; readonly revision: number } | null;
  readonly preview: 'idle' | 'loading' | 'ready' | 'absent' | 'waiting';
  readonly clipped: readonly PlanPreviewClip[];
  readonly sites: readonly string[];
  readonly diffs: readonly PlanItemDiff[];
  readonly notes: readonly LeadRevisionNote[];
}

export const emptyPlanCard: PlanCardSlot = { watch: null, preview: 'idle', clipped: [], sites: [], diffs: [], notes: [] };

export function planStatusText(status: PlanStatus, leadRevisions: number): string {
  if (status === 'awaiting_confirmation') return '待你确认';
  if (status === 'discarded') return '已放弃';
  if (status === 'closed') return '已确认';
  return leadRevisions === 0 ? '已开工' : `已开工 · 主管中途改过 ${leadRevisions} 次`;
}
