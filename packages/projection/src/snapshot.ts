// Scratch check (01 Section 7.5 Section 6, Section 8.1;08 Section 14.6): Snapshot.state Yeah.client Opacity, interface and matching tools are recognized as extrapolation states here.
// Only until field fields are found: each entry of the record type is an object, list type (e.g.handoffs) each object, individually and with the basis field (e. g.mode♪ And then ♪Tracked shape;
// Which of the fields in the entry that look at the initial value of this extrapolation is written from the same version of the extrapolation rule, which is the same shape.
import { isPlainObject, json, type Checked, type Schema, type SchemaIssue, type Snapshot } from '@product/protocol';
import type { Projected, Projection } from './projection.js';
import { isTracked } from './tracked.js';
import { createWorldProjection, type WorldState } from './world.js';

export function readSnapshot<S>(projection: Projection<S>, snapshot: Snapshot): Checked<Projected<S>> {
  const issues: SchemaIssue[] = [];
  if (snapshot.projectionVersion !== projection.projectionVersion) {
    issues.push({ path: 'projectionVersion', message: '推算规则版本不同，快照作废，要从检查点重算' });
  }
  const state = snapshot.state;
  if (!isPlainObject(state)) return { ok: false, issues: [...issues, { path: 'state', message: '期望对象' }] };
  if (state['headSeq'] !== snapshot.atSeq) issues.push({ path: 'state.headSeq', message: '期望等于外层的 atSeq' });
  if (state['projectionVersion'] !== snapshot.projectionVersion) issues.push({ path: 'state.projectionVersion', message: '期望等于外层的 projectionVersion' });
  if (typeof state['unknownEventCount'] !== 'number') issues.push({ path: 'state.unknownEventCount', message: '期望数' });
  const initial = new Map<string, unknown>(Object.entries(projection.initial()).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  for (const key of initial.keys()) {
    if (key === 'headSeq' || key === 'projectionVersion' || key === 'unknownEventCount') continue;
    const domain = state[key];
    const shape = initial.get(key);
    if (isTracked(shape)) {
      if (!isTracked(domain)) issues.push({ path: `state.${key}`, message: '期望带依据的字段（value、since、basis）' });
      continue;
    }
    if (Array.isArray(shape)) {
      if (!Array.isArray(domain)) {
        issues.push({ path: `state.${key}`, message: '期望数组' });
        continue;
      }
      const items: readonly unknown[] = domain;
      items.forEach((item, i) => {
        if (!isPlainObject(item)) issues.push({ path: `state.${key}[${i}]`, message: '期望对象' });
      });
      continue;
    }
    if (!isPlainObject(domain)) {
      issues.push({ path: `state.${key}`, message: '期望对象' });
      continue;
    }
    for (const id of Object.keys(domain).sort()) {
      if (!isPlainObject(domain[id])) issues.push({ path: `state.${key}.${id}`, message: '期望对象' });
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: state as Projected<S> };
}

/** Just...state No outside.Snapshot Time (execution record from derived.db Read the snapshot.Schema: atSeq Remove state Your own.headSeq,
 * The extrapolation of the rule to this.projection;the problem path from state root (of the check It's...at I'm not going to do it.*/
export function stateSchema<S>(projection: Projection<S>, name: string): Schema<Projected<S>> {
  return {
    name,
    shape: json().shape,
    check(value, at = '') {
      const head = isPlainObject(value) && typeof value['headSeq'] === 'number' ? value['headSeq'] : -1;
      const checked = readSnapshot(projection, { atSeq: head, projectionVersion: projection.projectionVersion, state: value });
      if (checked.ok) return checked;
      const issues = checked.issues.map((issue) => ({ ...issue, path: relocate(issue.path, at) }));
      return { ok: false, issues };
    },
  };
}

function relocate(path: string, at: string): string {
  const inner = path === 'state' ? '' : path.startsWith('state.') ? path.slice('state.'.length) : path;
  if (at === '') return inner;
  return inner === '' ? at : `${at}.${inner}`;
}

const world = createWorldProjection();

/** State of the whole world of the current version of the extrapolation rule (in thousands of US dollars)B2 Read it.derived.db- The snapshot.*/
export const worldStateSchema: Schema<Projected<WorldState>> = stateSchema(world, 'WorldState');

/** Use interface for guidance and reorientation (08 § 10)bootstrap, onSnapshot If you fail, you can take the snapshot.*/
export function readWorldSnapshot(snapshot: Snapshot): Checked<Projected<WorldState>> {
  return readSnapshot(world, snapshot);
}
