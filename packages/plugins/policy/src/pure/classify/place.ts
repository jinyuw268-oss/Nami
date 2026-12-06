// Where is a standardized path, and what is it? (05 Section 3.4); document tools, parameters of the route and re-direction of the order, and the sandbox intercept is used for this.
// Data catalogue, location of installation of this product, master directory, temporary catalogue of systems, systemWriteProtected Remove PolicyView.machine.
import type { ActionCategory, PolicyPlatformData } from '@product/protocol';
import { SHELL_CONFIG_NAMES } from '../data.js';
import { isAutoExecPath, isCredentialFile, isWithin } from '../paths.js';

export interface Machine {
  readonly home: string; readonly dataDir: string; readonly appRoot: string;
  readonly systemWriteProtected: readonly string[]; readonly tempWritable: readonly string[]; readonly selfAppIds: readonly string[];
}
export interface Place {
  readonly workspace: string; readonly scratch: string; readonly machine: Machine; readonly platform: PolicyPlatformData;
  /** Only valid slots are true when fully released. Data directories and installed locations are no longer separate product_protected. */
  readonly fullAccess?: boolean;
}

export const isProduct = (path: string, at: Place): boolean => isWithin(path, at.machine.dataDir) || isWithin(path, at.machine.appRoot);

/** Default and still keep the data directory and install location product_protected I'm not going to let go.*/
export const blocksProductPath = (path: string, at: Place): boolean => isProduct(path, at) && at.fullAccess !== true;

/** Working folder, Ben Agent The draft section, provisional catalogue of systems (9.3).*/
export const isInside = (path: string, at: Place): boolean =>
  isWithin(path, at.workspace) || isWithin(path, at.scratch) || at.machine.tempWritable.some((t) => isWithin(path, t));

/** And the deletion is: root, the master directory itself.systemWriteProtected or its superior, the entire data catalogue (3.4).*/
export const isCatastrophic = (path: string, at: Place): boolean =>
  path === '/' || path === at.machine.home || path === at.machine.dataDir || at.machine.systemWriteProtected.some((p) => isWithin(p, path));

/** The authorized person is not allowed to be released (6.2).*/
export const isUngrantable = (path: string, at: Place): boolean =>
  path === '/' || path === at.machine.home || at.machine.systemWriteProtected.includes(path) || isProduct(path, at);

/** Basic categories for inclusion in the objective (3.4)fs_write Line one.*/
export function writeCategory(path: string, at: Place): ActionCategory {
  if (blocksProductPath(path, at)) return 'product_protected';
  if (isAutoExecPath(path, at.workspace)) return 'auto_exec_config';
  return isInside(path, at) ? 'fs_write' : 'fs_outside';
}

/** Delete the basic category of the objective (3.4)fs_delete Line one.*/
export function deleteCategory(path: string, at: Place): ActionCategory {
  if (isCatastrophic(path, at)) return 'catastrophic';
  if (blocksProductPath(path, at)) return 'product_protected';
  if (isAutoExecPath(path, at.workspace)) return 'auto_exec_config';
  return isInside(path, at) ? 'fs_delete' : 'fs_outside';
}

// The location of the platform list can be written ~ beginning (06b Section 9 variables have been expanded by the loader)
function expand(pattern: string, home: string): string {
  return pattern === '~' || pattern.startsWith('~/') ? home + pattern.slice(1) : pattern;
}

/** Write categories (3.4 last two sentences) that are superimposed by path mode of the target: the document, the key string type secrets; shell Start the file.gitconfig, the configuration of the platform system_config. */
export function writeOverlays(path: string, at: Place): ActionCategory[] {
  const out: ActionCategory[] = [];
  if (isCredentialFile(path) || at.platform.credentialPaths.some((p) => isWithin(path, expand(p, at.machine.home)))) out.push('secrets');
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (SHELL_CONFIG_NAMES.has(name) || at.platform.systemConfigPaths.some((p) => isWithin(path, expand(p, at.machine.home)))) out.push('system_config');
  return out;
}
