// PolicyPlatformData (05 Section 12.4 ): determination data relating to the system, if placed on the Platform list policy In the column, when you decide.PolicyView.platform.
// Five in Section 12.4 without fields: determination of sensitive reading positions to be used, system protection positions, and identification of the product software PolicyView.machine
// (05 Section 4.1 ), by which the aircraft services from the Platform list sandbox, helper When the two columns are spread out, they're not copied here.
import { array, integer, named, object, optional, string, type Schema } from '../schema.js';
import { actionCategory, appStrictness, type ActionCategory, type AppStrictness } from '../vocabulary.js';
import { pathTemplate } from './template.js';

export interface PolicyPlatformData {
  /** Order rules (Section 3.5).args (a) A logarithmic ratio from the first parameter after the name of the application, with only one matching *; keyArity It's a command key. It's a couple of words, including a program name.*/
  commandRules: { program: string; args?: string[]; category: ActionCategory; keyArity: number; impliesSites?: string[] }[];
  credentialPaths: string[];            // Keyline, etc. certificate location (available)06b Section 9 Variables)
  systemConfigPaths: string[];          // Login Item, Prefer Settings, etc.
  appCatalog: { appId: string; strictness: AppStrictness; why: string }[];   // 05 Section 10.2
  safeShortcuts: string[];              // 05 Section 10.3 security list, e.g. "Primary+C"; Primary Press desktop.shortcutModifier Expand
}

const nonEmpty = string({ minLength: 1 });

export const policyPlatformData: Schema<PolicyPlatformData> = named('PolicyPlatformData', object({
  commandRules: array(object({
    program: nonEmpty, args: optional(array(string())), category: actionCategory, keyArity: integer({ min: 1 }), impliesSites: optional(array(nonEmpty)),
  })),
  credentialPaths: array(pathTemplate),
  systemConfigPaths: array(pathTemplate),
  appCatalog: array(object({ appId: nonEmpty, strictness: appStrictness, why: nonEmpty })),
  safeShortcuts: array(nonEmpty),
}));
