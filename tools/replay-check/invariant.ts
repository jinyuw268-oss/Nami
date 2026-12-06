// Non-variant check engagement (section 13.2 of the division of labour plan): one per article src/invariants/I-xx.ts Export invariant: InvariantCheck;
// The table of contents shows that the common registration form is not changed.B3, B4 The numbers are not conflicting.check Back undefined It means that the missing input is not checked (if not -secrets It's...I-17 I'm not sure.not_checked.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VerifyRecord } from './record.js';
import type { InvariantOutcome } from './verify-report.js';

export interface InvariantCheck {
  readonly id: string;
  check(record: VerifyRecord): InvariantOutcome | undefined;
}

const MODULE = /^(I-\d{2})\.js$/;

function isInvariantCheck(value: unknown): value is InvariantCheck {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' && 'check' in value && typeof value.check === 'function';
}

/** dir It is a compiled directory.dist/replay-check/src/invariants/) There is no one.*/
export async function discoverInvariants(dir: string): Promise<Map<string, InvariantCheck>> {
  const found = new Map<string, InvariantCheck>();
  if (!fs.existsSync(dir)) return found;
  for (const name of fs.readdirSync(dir).sort()) {
    const id = MODULE.exec(name)?.[1];
    if (id === undefined) continue;
    const loaded: unknown = await import(pathToFileURL(path.join(dir, name)).href);
    const invariant = typeof loaded === 'object' && loaded !== null && 'invariant' in loaded ? loaded.invariant : undefined;
    if (!isInvariantCheck(invariant) || invariant.id !== id) throw new Error(`${name} 要导出 invariant: InvariantCheck，且 id 为 ${id}`);
    found.set(id, invariant);
  }
  return found;
}
