// Run the reading of directories and "started" tags (in the first place)06b Section 6.4. After the withdrawal of the packaging process:
//   One, yes.result.json (b) Take it as its standard; result.json and started.json None = target not up, press start failure;
//   Three.started.json♪ Can't figure it out ♪wrapperLost, the target may already be operational;`.started.json.tmp-*`It's a half-written temporary file, ignored.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StartedMarker } from '@product/contracts';
import { parseJson, type RunId } from '@product/protocol';
import { startedMarkerSchema } from './wire.js';

export const RESULT_FILE = 'result.json';
export const STARTED_FILE = 'started.json';

/** Operational catalogue of the packaging process: <Data Catalogue>/exec/runs/<runId>/. */
export function runDirectory(dataDir: string, runId: RunId): string {
  return join(dataDir, 'exec', 'runs', runId);
}

/** none: No tag file; unreadable: file available but unable to read or interpret (based on "possibly running" without a credible process number).*/
export type MarkerRead = { state: 'none' } | { state: 'unreadable' } | { state: 'ok'; marker: StartedMarker };

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

export async function readStartedMarker(dataDir: string, runId: RunId): Promise<MarkerRead> {
  let text: string;
  try {
    text = await readFile(join(runDirectory(dataDir, runId), STARTED_FILE), 'utf8');
  } catch (error) {
    // Expected failure: documents do not exist or do not come up; other reasons for not reading (authorities, lists) are counted as "files but not read" and not as not.
    return errorCode(error) === 'ENOENT' ? { state: 'none' } : { state: 'unreadable' };
  }
  const checked = parseJson(text, startedMarkerSchema);
  return checked.ok ? { state: 'ok', marker: checked.value } : { state: 'unreadable' };
}
