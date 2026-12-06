// Location of draft area (06 Section 3.1)D-03: under the temporary directory of systems product-scratch/<agentId>/ min tmp/(Designation and liquidation) and cache/(Reservations);
// Same floor._shell/Fire!shell Set up a snapshot (3.4). It's a sandbox strategy.writeDeny Lee, the orders are not changed.
// System temporary directory by caller Node The interface is sent in when it's taken to the real path, and there's no system path written here.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export const SCRATCH_DIR_NAME = 'product-scratch';
const SHELL_DIR_NAME = '_shell';
/** Quick, by file name 06 Section 3.1, snapshot.zsh. */
const SNAPSHOT_FILE_NAME = 'snapshot.zsh';

export interface ScratchLayout {
  /** product-scratch/<agentId>: Variables in Platform List $ {scratch}. */
  root: string;
  /** Command temporary directory (%2)TMPDIR Point this to me. Clear the area at the end of the assignment.*/
  tmp: string;
  /** Tool Cache (%1)npm, pip) ), Keeps, Over 2 GB From the old ones.*/
  cache: string;
}

/** Draft regional master directory: product-scratch/All Agent and_shell It's all under it.*/
export function scratchBase(tempRoot: string): string {
  return join(tempRoot, SCRATCH_DIR_NAME);
}

export function scratchLayout(tempRoot: string, agentId: string): ScratchLayout {
  // agentId From the product ' s own logo (in the case of the product)agt_Add characters) without path separator; block here again to avoid spelling out the path beyond the level
  if (agentId === '' || agentId.includes('/') || agentId.includes('\\') || agentId === '.' || agentId === '..' || agentId === SHELL_DIR_NAME) {
    throw new RangeError(`不能当草稿区目录名：${agentId}`);
  }
  const root = join(scratchBase(tempRoot), agentId);
  return { root, tmp: join(root, 'tmp'), cache: join(root, 'cache') };
}

export interface ShellSnapshotLocation { dir: string; file: string }

export function shellSnapshotLocation(tempRoot: string): ShellSnapshotLocation {
  const dir = join(scratchBase(tempRoot), SHELL_DIR_NAME);
  return { dir, file: join(dir, SNAPSHOT_FILE_NAME) };
}

/** Build it.tmp/, cache/(only users are allowed in); no mistakes are made.*/
export async function ensureScratch(layout: ScratchLayout): Promise<void> {
  await mkdir(layout.tmp, { recursive: true, mode: 0o700 });
  await mkdir(layout.cache, { recursive: true, mode: 0o700 });
}
