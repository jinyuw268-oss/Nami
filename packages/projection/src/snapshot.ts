// 快照校验（01 第 7.5 节第 6 条、第 8.1 节；08 第 14.6 节）：Snapshot.state 对 client 不透明，界面和比对工具拿到后由这里认成推算状态。
// 只查到领域字段为止：记录型的每一条是对象，列表型（如 handoffs）的每一项是对象，单个带依据的字段（如 mode）合 Tracked 的形状；
// 是哪一种看这份推算的初值。条目里的字段由同一版本的推算规则写出，版本相同即形状相同。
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

/** 只有 state、没有外层 Snapshot 时（执行记录从 derived.db 读快照）用的 Schema：atSeq 取 state 自己的 headSeq，
 *  推算规则版本取这份 projection 的；问题路径从 state 的根（check 的 at）算起。 */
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

/** 当前版本推算规则的整份世界状态（B2 读 derived.db 的快照用）。 */
export const worldStateSchema: Schema<Projected<WorldState>> = stateSchema(world, 'WorldState');

/** 界面引导和重新引导时用（08 第 10 节 bootstrap、onSnapshot）：不合格就当作没取到，重新取快照。 */
export function readWorldSnapshot(snapshot: Snapshot): Checked<Projected<WorldState>> {
  return readSnapshot(world, snapshot);
}
