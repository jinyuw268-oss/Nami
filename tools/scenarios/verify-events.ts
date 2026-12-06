// Memory execution record in hold Let go. We'll run the whole thing after the scene.replay-check verify (P2-15).
// Time and inspection are in place.tools/; export directories without large content files (01 Section 9.3), I-18 No request for files for export in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorldProjection } from '@product/projection';
import { CATALOG_VERSION, type EventEnvelope } from '@product/protocol';
import { fakeSecret, tempDir } from '@product/testkit';
import { discoverInvariants } from '../replay-check/invariant.js';
import { INVARIANTS, INVARIANTS_VERSION } from '../replay-check/invariants.js';
import { runVerify } from '../replay-check/verify.js';

const INVARIANTS_DIR = fileURLToPath(new URL('../replay-check/src/invariants/', import.meta.url));

export interface EventsVerify {
  readonly result: string;
  readonly failed: readonly string[];
  readonly notes: readonly string[];
}

/** Write down the events that have landed on the disk and run all the variables by stage 2.fail and not_checked It's not working.*/
export async function verifyEvents(events: readonly EventEnvelope[], stage = 2): Promise<EventsVerify> {
  const dir = tempDir('verify-events');
  fs.mkdirSync(dir, { recursive: true });
  const first = events[0];
  const last = events.at(-1);
  const manifest = {
    catalogVersion: CATALOG_VERSION,
    projectionVersion: createWorldProjection().projectionVersion,
    invariantsVersion: INVARIANTS_VERSION,
    rootTaskIds: [],
    runs: first === undefined || last === undefined ? [] : [{
      seqRange: [first.seq, last.seq], prevHash: '', lastHash: last.hash,
    }],
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  const secrets = path.join(dir, 'fake-secrets.txt');
  fs.writeFileSync(secrets, `${fakeSecret('verify-events')}\n`, { mode: 0o600 });
  const checks = await discoverInvariants(INVARIANTS_DIR);
  const report = await runVerify({
    source: { kind: 'export', path: dir }, mode: 'final', selection: INVARIANTS.map((one) => one.id), stage, secrets,
  }, checks);
  const failed = report.result === 'error'
    ? [report.error ?? 'verify 出错']
    : report.invariants
      .filter((one) => one.status === 'fail' || one.status === 'not_checked')
      .map((one) => {
        const detail = one.violations.map((v) => `seq=${v.seq} ${v.message}`).join('；');
        return detail === '' ? `${one.id} ${one.status}` : `${one.id} ${one.status}：${detail}`;
      });
  const notes = report.invariants
    .filter((one) => one.status === 'pass' || one.status === 'not_applicable' || one.status === 'not_due')
    .map((one) => `${one.id} ${one.status}`);
  return { result: report.result === 'error' || failed.length > 0 ? 'fail' : 'pass', failed, notes };
}
