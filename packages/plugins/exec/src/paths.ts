// Pure rules for path standardization and work folder check (Section 3.1 of 06).
// Here's only geometric fact: what's the real path, not in a directory, is the working folders not fit. How does it fit into 05?
// ResolvedPath, FsCapability These interface types are attributed to contracts Wait.P1-07 Then by resolveTarget, validateWorkspace Pack one layer and use the function here.
import fs from 'node:fs';
import path from 'node:path';

/** Do it before comparison.Unicode NFC Normalization (06 Section 3.1). Whether or not the case is sensitive to the result of the true path, does not determine.*/
export function toCompareForm(value: string): string {
  return value.normalize('NFC');
}

const stripTrailingSeparators = (value: string): string => {
  const root = path.parse(value).root;
  let end = value.length;
  while (end > root.length && value.endsWith(path.sep, end)) end -= path.sep.length;
  return value.slice(0, end);
};

/** Two absolute paths point to the same position (NFC After that, word by word, ignore the end separator).*/
export function sameLocation(a: string, b: string): boolean {
  if (!path.isAbsolute(a) || !path.isAbsolute(b)) return false;
  return stripTrailingSeparators(toCompareForm(path.resolve(a))) === stripTrailingSeparators(toCompareForm(path.resolve(b)));
}

/** child Yes.parent Inside. Compared by path: the same prefixed brother catalogue does not count. Both are absolute paths.*/
export function isInside(parent: string, child: string): boolean {
  if (!path.isAbsolute(parent) || !path.isAbsolute(child)) return false;
  const relation = path.relative(toCompareForm(path.resolve(parent)), toCompareForm(path.resolve(child)));
  return relation === '' || (relation !== '..' && !relation.startsWith(`..${path.sep}`) && !path.isAbsolute(relation));
}

export type RealKind = 'file' | 'dir' | 'other';
export interface RealPath { real: string; exists: boolean; kind?: RealKind }

const MAX_LINK_HOPS = 40;

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

function kindOf(real: string): RealKind | undefined {
  try {
    const stat = fs.statSync(real);
    return stat.isFile() ? 'file' : stat.isDirectory() ? 'dir' : 'other';
  } catch {
    // Expected failure: just removed from the real path as unknown
    return undefined;
  }
}

/**
 * Relative Path by base Which is, "Fix it" and then "Pretty it" to the last remaining part of the existing maximum prefix.
 * The emptied symbol link is based on the position it points to, because writing to it leads to the target. Circles, over-scatters, drops, press non-existent, returns as it is.
 */
export function resolveReal(input: string, base: string): RealPath {
  let pending = path.resolve(base, input);
  for (let hops = 0; hops <= MAX_LINK_HOPS; hops += 1) {
    const rest: string[] = [];
    let current = pending;
    for (;;) {
      try {
        const real = fs.realpathSync.native(current);
        const joined = rest.length === 0 ? real : path.join(real, ...rest);
        if (rest.length > 0) return { real: joined, exists: false };
        const kind = kindOf(real);
        return kind === undefined ? { real, exists: true } : { real, exists: true, kind };
      } catch (error) {
        if (errorCode(error) !== 'ENOENT' && errorCode(error) !== 'ENOTDIR' && errorCode(error) !== 'ELOOP') return { real: pending, exists: false };
      }
      let target: string | undefined;
      try {
        if (fs.lstatSync(current).isSymbolicLink()) target = path.resolve(path.dirname(current), fs.readlinkSync(current));
      } catch {
        // Intended failure: this paragraph does not exist (lstat It's not a symbol link. Then go up and look for an existing prefix.
        target = undefined;
      }
      if (target !== undefined) {
        pending = rest.length === 0 ? target : path.join(target, ...rest);
        break;
      }
      const parent = path.dirname(current);
      if (parent === current) return { real: pending, exists: false };
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
  return { real: pending, exists: false };
}

/** Location of the machine: master directory, data catalogue, application package, and sensitive position as listed in the Platform List (06 Section 3.1 "Check at Selection").*/
export interface MachineLocations {
  home: string;
  dataDir: string;
  appRoot: string;
  sensitive: readonly string[];
}

export type WorkspaceRefusal =
  | 'not_absolute' | 'not_a_directory' | 'filesystem_root' | 'home_directory'
  | 'data_directory' | 'app_bundle' | 'sensitive_location' | 'contains_protected';

export type WorkspaceCheck = { ok: true; real: string } | { ok: false; reason: WorkspaceRefusal };

/**
 * Work folders are not eligible: they must be existing directories, judged by the true path; they must not be the root of the file system, the main directory itself, the data directory or the location therein,
 * Neither should it contain a catalogue of data, application packages or sensitive locations (06 Section 3.1). Selecting a work folder is authorized to "write in it" and is too wide to be built.
*/
export function checkWorkspacePath(input: string, machine: MachineLocations): WorkspaceCheck {
  if (!path.isAbsolute(input)) return { ok: false, reason: 'not_absolute' };
  const resolved = resolveReal(input, path.parse(input).root);
  if (!resolved.exists || resolved.kind !== 'dir') return { ok: false, reason: 'not_a_directory' };
  const real = resolved.real;
  if (sameLocation(real, path.parse(real).root)) return { ok: false, reason: 'filesystem_root' };
  const real_of = (value: string): string => resolveReal(value, path.parse(path.resolve(value)).root).real;
  const home = real_of(machine.home);
  const dataDir = real_of(machine.dataDir);
  const appRoot = real_of(machine.appRoot);
  const sensitive = machine.sensitive.map(real_of);
  if (sameLocation(real, home)) return { ok: false, reason: 'home_directory' };
  if (isInside(dataDir, real)) return { ok: false, reason: 'data_directory' };
  if (isInside(appRoot, real)) return { ok: false, reason: 'app_bundle' };
  if (sensitive.some((place) => isInside(place, real))) return { ok: false, reason: 'sensitive_location' };
  if ([dataDir, appRoot, ...sensitive].some((place) => isInside(real, place))) return { ok: false, reason: 'contains_protected' };
  return { ok: true, real };
}
