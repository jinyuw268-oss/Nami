// Cross-border extrapolation (06 Section 4.4 3 tranche): Order not to quit, list of platforms in wrong output sandbox.denialPatterns Columns of hints (in case of case),
// And you can find a path outside the border, and you can write a "inferred writing intercept"; you can't find a path, and the target is marked as unknown...may or may not, so I'll just add to the second tranche.
// Pure function: What is outside the boundary, determined by the strategy of this operation: not write in, or write♪ And the inside is covered ♪writeDeny, writeDenyPatterns Covered.
import path from 'node:path';
import type { DenialRecord, SandboxPolicy } from '@product/contracts';
import type { EpochMs } from '@product/protocol';
import { compileGlob } from '../glob.js';
import { isInside } from '../paths.js';

/** Run a few extrapolations at a time; only one in the same path.*/
export const MAX_INFERRED = 5;

export interface InferInput {
  exitCode: number | null;
  /** Wrong output.*/
  stderr: string;
  /** List of platforms sandbox.denialPatterns. */
  patterns: readonly string[];
  cwd: string;
  home: string;
  /** Error-resulting program 's own path (in the case of a computer)shell The name is often written as prefix at the beginning of the wrong line, like "<shell>: < Path:..." >, not as the target of the stop.*/
  ignore?: readonly string[];
  policy: SandboxPolicy;
  at: EpochMs;
}

// kill Blocked: The system does not write a record of violations, but only recognizes them from the output: shell Built in-house.kill and kill" and the order is to be reported in error and error "kill" and "operation not permitted".
const KILL_BLOCKED = /(?:^|[\s:/(])kill\b[^\n]*operation not permitted/i;

// In the paragraph beginning with /,... /, ~ / to blank, quote, colon, comma, semicolon, to right brackets.
const PATH_TOKEN = /(?:^|[\s'"`(=])((?:~|\.{1,2})?\/[^\s'"`:,;)]*)/g;

function absolute(token: string, input: InferInput): string {
  if (token.startsWith('~/')) return path.join(input.home, token.slice(2));
  return path.resolve(input.cwd, token);
}

export function outsideBoundary(target: string, policy: SandboxPolicy): boolean {
  const writable = policy.write.some((rule) => (rule.subtree ? isInside(rule.path, target) : rule.path === target));
  if (!writable) return true;
  if (policy.writeDeny?.some((rule) => (rule.subtree ? isInside(rule.path, target) : rule.path === target)) === true) return true;
  return policy.writeDenyPatterns?.some((entry) => isInside(entry.root, target) && compileGlob(entry.pattern)(path.relative(entry.root, target))) === true;
}

export function inferDenials(input: InferInput): DenialRecord[] {
  if (input.exitCode === null || input.exitCode === 0) return [];
  const needles = input.patterns.map((pattern) => pattern.toLowerCase()).filter((pattern) => pattern !== '');
  if (needles.length === 0) return [];
  const hits = input.stderr.split('\n').filter((line) => needles.some((needle) => line.toLowerCase().includes(needle)));
  if (hits.length === 0) return [];
  const targets: string[] = [];
  let signalBlocked = false;
  for (const line of hits) {
    if (KILL_BLOCKED.test(line)) {
      // The signal is blocked: remember one.exec, the number in this line is the process number, not the path.
      signalBlocked = true;
      continue;
    }
    for (const match of line.matchAll(PATH_TOKEN)) {
      const token = match[1];
      if (token === undefined || token.length < 2) continue;
      const target = absolute(token, input);
      if (input.ignore?.includes(target) === true) continue;
      if (outsideBoundary(target, input.policy) && !targets.includes(target)) targets.push(target);
    }
  }
  const shown = targets.length === 0 && !signalBlocked ? ['unknown'] : targets.slice(0, MAX_INFERRED);
  const written = shown.map((target): DenialRecord => ({ op: 'write', target, via: 'inferred', at: input.at }));
  return signalBlocked ? [{ op: 'exec', target: 'kill', via: 'inferred', at: input.at }, ...written] : written;
}
