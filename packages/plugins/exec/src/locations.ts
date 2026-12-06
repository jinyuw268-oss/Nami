// Spelling of locations on this machine (Section 3.1, 4.2): Checking work folders when creating a task MachineLocations (K In assembly)
// Sandbox strategy and intercept record match.exec.denyRead... that the settings contain the original user writing: start with / or start with ~; ~ expand here by using the master directory.
import { tmpdir } from 'node:os';
import { isAbsolute, parse } from 'node:path';
import type { PlatformManifest } from '@product/protocol';
import { expandPathVariables } from './env.js';
import { isInside, resolveReal, type MachineLocations } from './paths.js';

/** Expand one of the settings ~: Only recognize ~ and ~/... and return the other as it is (relative path)settings.set- I've refused.*/
export function expandHome(entry: string, home: string): string {
  if (entry === '~') return home;
  return entry.startsWith('~/') ? `${home}/${entry.slice(2)}` : entry;
}

/** exec.denyRead One: the original text in the settings, spread out the position after, the real path.*/
export interface DenyReadEntry { entry: string; expanded: string; real: string }

export function denyReadEntries(entries: readonly string[], home: string): DenyReadEntry[] {
  return entries.map((entry) => {
    const expanded = expandHome(entry, home);
    return { entry, expanded, real: resolveReal(expanded, home).real };
  });
}

/**
 * The people who were stopped were read.exec.denyRead In which: nothing in the same text as in the settings.undefined.
 * The path in the record may be the real path, or it may be the way the order is written, both of which are compared; it falls in the middle of several pieces.
*/
export function denyReadEntryFor(target: string, entries: readonly DenyReadEntry[]): string | undefined {
  if (!isAbsolute(target)) return undefined;
  const real = resolveReal(target, parse(target).root).real;
  let best: DenyReadEntry | undefined;
  for (const candidate of entries) {
    const hit = [candidate.real, candidate.expanded].some((place) => isInside(place, target) || isInside(place, real));
    if (hit && (best === undefined || candidate.real.length > best.real.length)) best = candidate;
  }
  return best?.entry;
}

export interface MachineLocationsInput {
  manifest: PlatformManifest;
  /** User Home Directory, Data Catalogue for this Product (whole, not a subdirectorial for a plugin), Apply root: and hand over createExecPlugin The same one.*/
  home: string;
  dataDir: string;
  appRoot: string;
  /** Settings exec.denyRead The value of this moment, as it is written by the user.*/
  denyRead: readonly string[];
  /** Platform List $ {tmp} Value; Default Access System Temporary Directory.*/
  tempRoot?: string;
}

/**
 * Check working folders while creating a task (06 Section 3.1)validateWorkspace The location of the plane.sensitive= List of Platforms sandbox.sensitiveReadDeny
 * (Extension path variable) plus settings exec.denyRead (expand ~ ). Not policy.credentialPaths:06 Section 3.1 does not list it and no special treatment is required by the location of the document.
 * Setup will change at any time: don't store the current spell for every check.scratch♪ Skipped item: It was only given to one Agent Only when command is given (06b Section 9) and falls under the interim catalogue of systems.
*/
export function machineLocations(input: MachineLocationsInput): MachineLocations {
  const variables = { home: input.home, tmp: input.tempRoot ?? tmpdir(), dataDir: input.dataDir, appRoot: input.appRoot };
  const fromManifest = [...input.manifest.sandbox.sensitiveReadDeny]
    .filter((template) => !template.includes('${scratch}'))
    .map((template) => expandPathVariables(template, variables));
  const fromSettings = input.denyRead.map((entry) => expandHome(entry, input.home));
  const sensitive = [...new Set([...fromManifest, ...fromSettings])].filter((place) => isAbsolute(place));
  return { home: input.home, dataDir: input.dataDir, appRoot: input.appRoot, sensitive };
}
