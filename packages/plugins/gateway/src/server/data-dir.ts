// (a) Checking data directories on start-up (08, section 8.3 step 1, section 9.1; SR-09: The data catalogue and everything below it can only be read and written by the current user.
// One count "others touch": a group or someone else has a reading and writing degree on it, and every level of the directory down the data catalogue goes in (execution level); the one below which you can't get in is no longer counted.
// One found that is not a current user, and it counts.lstat, do not link to symbols, do not read the file contents; only this one is the only data catalogue that you have. The list is not (not built yet) counted.
import fs from 'node:fs';
import path from 'node:path';

const OTHERS_RW = 0o066;
const OTHERS_X = 0o011;

function exposed(target: string, reachable: boolean, uid: number | undefined): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(target);
  } catch (error) {
    // Expected failure: just deleted from the search, or the data catalogue is not in place.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
  if (stat.isSymbolicLink()) return false;
  if (uid !== undefined && stat.uid !== uid) return true;
  if (reachable && (stat.mode & OTHERS_RW) !== 0) return true;
  if (!stat.isDirectory()) return false;
  const inside = reachable && (stat.mode & OTHERS_X) !== 0;
  if (!inside) return false;
  return fs.readdirSync(target).some((name) => exposed(path.join(target, name), inside, uid));
}

export function dataDirWarnings(dataDir: string): 'data_dir_permissions'[] {
  return exposed(dataDir, true, process.getuid?.()) ? ['data_dir_permissions'] : [];
}
