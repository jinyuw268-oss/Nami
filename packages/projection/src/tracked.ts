// Based status field (01 Section 7.2, 7.4): extrapolation rule Tracked Fields only for new values track () Construct, with a basis.
import type { EpochMs, Seq } from '@product/protocol';

/** since: the time of the event entering this value; basis: the event on which the basis is based, containing at least the one that entered this value (01 Section 7.2).*/
export interface Tracked<T> { value: T; since: EpochMs; basis: Seq[] }

/** Other grounds: a serial number, an event, or something Tracked Fields (take it all on the basis of the combination of parts).*/
export type BasisSource = Seq | { readonly seq: Seq } | { readonly basis: readonly Seq[] };

export function track<T>(value: T, event: { readonly seq: Seq; readonly ts: EpochMs }, ...more: readonly BasisSource[]): Tracked<T> {
  const basis = new Set<Seq>([event.seq]);
  for (const source of more) {
    if (typeof source === 'number') basis.add(source);
    else if ('basis' in source) for (const seq of source.basis) basis.add(seq);
    else basis.add(source.seq);
  }
  return { value, since: event.ts, basis: [...basis].sort((a, b) => a - b) };
}

const TRACKED_KEYS = ['basis', 'since', 'value'];

/** By Shape Tracked: Normal object, just right value, since, basis Three keys.since Yes, I do.basis It's a number.*/
export function isTracked(value: unknown): value is Tracked<unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  if (keys.length !== TRACKED_KEYS.length || keys.some((key, i) => key !== TRACKED_KEYS[i])) return false;
  if (!('since' in value) || !('basis' in value)) return false;
  const { since, basis } = value;
  return typeof since === 'number' && Array.isArray(basis) && basis.every((seq: unknown) => typeof seq === 'number');
}
