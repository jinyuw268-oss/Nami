// sandbox-watch How did the records come to be?DenialRecord (06) Section 4.4, 2nd tranche; 06b Section 6.5. Pure function, without process, without file.
// Do three things: throw away the noise that rule-setting is bound to generate.mach-lookup com.apple.diagnosticd)
// 2 Recordings such as hard links, target It's a link and target two paths, open, and either path is protected, and it's undeserving.
// 3 Conversion DenialRecord (Sources)os_log).
// No: to decide whether to turn into a request for approval (05); "forfeit" is not "not stopped" and only to deal with receipt.
import path from 'node:path';
import type { DenialRecord, WatchedDenial } from '@product/contracts';
import { isInside } from '../paths.js';

/** The bottom line is not allowed, almost every order is run over the last systematic diagnostic service. Throwing it out is not a sandbox: the rules are the same, but it is not reported as an order.*/
export const NOISE_MACH_SERVICE = 'com.apple.diagnosticd';

export function isNoise(watched: Pick<WatchedDenial, 'operation' | 'target'>): boolean {
  return watched.operation === 'mach-lookup' && watched.target === NOISE_MACH_SERVICE;
}

/** A hard link-type operation: the system writes two paths behind the operating name.*/
export function isLinkOperation(operation: string): boolean {
  return operation.startsWith('forbidden-link') || operation.startsWith('file-link');
}

export interface LinkContext {
  /** Protected location: Data catalogue, location of installation of the product (Section 9.1 05).*/
  protectedRoots: readonly string[];
  /** Is this path within the range allowed for this operation; not sorted.*/
  writable?(target: string): boolean;
}

const SEPARATOR = ' /';

/** List all possible cut methods for "Road I": the second path must start; there may be more than one slot in the path.*/
export function splitCandidates(target: string): [string, string][] {
  const found: [string, string][] = [];
  if (!target.startsWith('/')) return found;
  let at = target.indexOf(SEPARATOR);
  while (at !== -1) {
    const first = target.slice(0, at);
    const second = target.slice(at + 1);
    if (first !== '' && second.length > 1) found.push([first, second]);
    at = target.indexOf(SEPARATOR, at + 1);
  }
  return found;
}

function protectedBy(roots: readonly string[], target: string): boolean {
  return roots.some((root) => isInside(path.resolve(root), path.resolve(target)));
}

/**
 * Hardlink Record target I'm going to be a target or two.
 * - Any one of the cutting paths falls in the protected position: only that path is reported (the most severe of the sentences according to the protected judgement);
 * - Only one cut (clarified): both paths are reported and not in front of the rows in the permitted range (only the first one is handed over to the decision);
 * - There is more than one cut, and no protected position: the whole section is a target, and it will not fall into any permitted writing, according to the most conservative judgment.
 */
export function linkTargets(target: string, context: LinkContext): string[] {
  const candidates = splitCandidates(target);
  if (candidates.length === 0) return [target];
  for (const [first, second] of candidates) {
    if (protectedBy(context.protectedRoots, first)) return [first];
    if (protectedBy(context.protectedRoots, second)) return [second];
  }
  const only = candidates[0];
  if (candidates.length > 1 || only === undefined) return [target];
  const writable = context.writable;
  return writable === undefined ? [...only] : [...only].sort((left, right) => Number(writable(left)) - Number(writable(right)));
}

/** One.sandbox-watch The record is going to go in.RunResult.denials;noise returns empty arrays.*/
export function recordsOf(watched: WatchedDenial, context: LinkContext): DenialRecord[] {
  if (isNoise(watched)) return [];
  const targets = isLinkOperation(watched.operation) ? linkTargets(watched.target, context) : [watched.target === '' ? 'unknown' : watched.target];
  return targets.map((target): DenialRecord => ({ op: watched.op, target, via: 'os_log', at: watched.at }));
}
