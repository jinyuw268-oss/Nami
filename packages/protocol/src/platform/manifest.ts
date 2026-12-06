// List of platforms PlatformManifest (06b Section 9: Part of Packing Configuration (Packing)packaging/< System > /platform.json I'll be there after packing.Contents/Resources/platform.json),
// Focus all system-related paths, commands and description text, and this machine service does it, and the system is not judged in code.
// 06b: Unknown keys, missing mandatory entries, and the service refused to start and explained the reasons, so each layer of object did not have many keys. Fields and notes 06b Section 9 is reproduced in one copy.
// ${...} in the path category field template.ts Five of them.
// ActionCategory, AppStrictness, PermissionKind Three take-up tables in./vocabulary.ts (05, 06b The type, the event and the interface line, here only.
import { array, boolean, literal, named, object, oneOf, optional, record, refine, string, type Schema } from '../schema.js';
import { permissionKind, type PermissionKind } from '../vocabulary.js';
import { policyPlatformData, type PolicyPlatformData } from './policy-data.js';
import { pathTemplate, startupPathTemplate, templateText } from './template.js';

export interface PlatformManifest {
  manifestVersion: 1;
  os: { family: string; displayName: string };          // Only for displaying and writing tips
  runtime: { node: string; service: string };           // By-product.Node Apply root directory relative to the service portal; develop list to this machine Node (11 Section 1.1)
  helper: {
    executable: string;                                  // Relatively applied root directory
    route: 'A' | 'A2' | 'B';                             // Phase 0 Conclusion 06b Section 1.3)
    standaloneRoute: 'A' | 'B';
    launchCommand?: string[];                            // Route B Command to use a system pullup auxiliary program
    permissionsHolder: string;                           // "Who do you want to authorize?"
    selfAppIds: string[];                                // This product owns software identification; handshakes to the auxiliary program with the process number (Performance)06b Section 3.2.PolicyView.machine Hand over to the judge.
  };
  shell: {
    program: string; args: string[];                     // Command =program + args + [snapshotLoad+ line break + original command] (06 Section 3.4)
    envProbeArgs: string[];                              // Use your login on startup shell Take one environment: output to NUL Separated "name = value"; empty arrays indicate no take, only service their environment in their own right
    snapshotArgs: string[];                              // Take one on the start.shell The settings for snapshots (other names, functions, options), output to standard output
    snapshotLoad: string;                                // One sentence to be executed before each command: read the snapshot, the snapshot path in the variable PRODUCT_SHELL_SNAPSHOT Lee; no quickshot system with empty string snapshotArgs as empty array
    // 06b Section 9 has a third value.Windows The one.shell).Write packages/The source code will be check:platform (Section 7.3, no exemptions),
    // Take these two first; how do you write them?posix (05 Section 3.5 )
    // TODO (P1-19-1 Do it.Windows Add a third withdrawal value to the release (registered in tools/check/open-items.json)
    kind: 'posix' | 'cmd'; displayName: string;
  };
  env: {
    drop: string[];                                      // The variable that was removed during the whole inheritance: it was only for the product to run itself, not for the order.
    set: Record<string, string>;                         // Fixed settings variable (the value can be taken using path variables and the value can be empty)
    cacheVars: Record<string, string>;                   // Cache Variables to Draft Area
  };
  policy: PolicyPlatformData;                            // Section 12.4: Command rules, certificate and system configuration, software catalogue, security shortcuts
  sandbox: {
    sensitiveReadDeny: string[];                         // Only the data directories; you add them to the settings exec.denyRead (06 Section 4.2. Commenced at start-up, not with ${scratch}
    tempWritable: string[];                              // Default writeable system temporary directory. All Agent Common, not use $ {scratch}
    runtimeReadRoots: string[];                          // read.mode='only Auto-Add to
    systemWriteProtected: string[];                      // For decision-making level only (05)PolicyView.machine),do not send to sandbox policy again. Start with ${)scratch}
    denialPatterns: string[];                            // 06 Section 4.4 3 tranche; case-by-case matching
    detection: ('os_error' | 'os_log' | 'inferred')[];   // Phase 0 Conclusion
    loopback: 'proxy_only' | 'deny_product';             // Settings exec.allowLocalBinding The return ring strategy used to close it.06b Section 9 proxy_only); always open deny_product: Rejected 05 PolicyView.productEndpoints Port in, release the rest of the loop back port (06 Section 4.3)
  };
  browser: { channel: 'chrome'; executablePath?: string; installHelpUrl: string; cftAllowed: boolean };
  desktop: {
    available: boolean;
    permissions: PermissionKind[];
    settingsUrls: Partial<Record<PermissionKind, string>>;
    shortcutModifier: 'Meta' | 'Control';
    agentHints: string[];                                // System Hint to write to third tier tool description
  };
  lan?: {
    bonjourNameCommand: string[];                        // Reader Bonjour Command by name (Procedure + Parameters); standard output removes the first blank after "...local" LAN, LAN Host White List (08)D-16; not a system to write this column.local Alternative. Write at least one. Every one is empty, the path variable is not spread.
  };
}

const nonEmpty = string({ minLength: 1 });

// Orders shell: The parameters for the quick read and the photo are either both empty or empty (06b Section 9 "The system without a snapshot is empty, and at the same time, snapshotArgs (a) is an empty array";
// The single item in the list of three parameters can be an empty string (06b Section 9 "Only one can be empty..."), program, displayName No way.
const shellSettings = refine(
  object({
    program: nonEmpty, args: array(string()), envProbeArgs: array(string()), snapshotArgs: array(string()), snapshotLoad: string(),
    kind: oneOf(['posix', 'cmd']), displayName: nonEmpty,
  }),
  'snapshotLoad 与 snapshotArgs 要么都写（读入句不空、拍快照的参数不空），要么都空（空串、空数组）（06b 第 9 节）',
  (shell) => (shell.snapshotLoad === '') === (shell.snapshotArgs.length === 0),
);

export const platformManifest: Schema<PlatformManifest> = named('PlatformManifest', object({
  manifestVersion: literal(1),
  os: object({ family: nonEmpty, displayName: nonEmpty }),
  runtime: object({ node: nonEmpty, service: nonEmpty }),
  helper: object({
    executable: nonEmpty, route: oneOf(['A', 'A2', 'B']), standaloneRoute: oneOf(['A', 'B']),
    launchCommand: optional(array(nonEmpty, { minLength: 1 })), permissionsHolder: nonEmpty, selfAppIds: array(nonEmpty),
  }),
  shell: shellSettings,
  env: object({
    drop: array(nonEmpty),
    set: record(templateText, { key: nonEmpty }), cacheVars: record(pathTemplate, { key: nonEmpty }),
  }),
  policy: policyPlatformData,
  sandbox: object({
    sensitiveReadDeny: array(startupPathTemplate), tempWritable: array(startupPathTemplate), runtimeReadRoots: array(pathTemplate),
    systemWriteProtected: array(startupPathTemplate),
    denialPatterns: array(nonEmpty),   // Empty text will match all outputs, so no empty text
    detection: array(oneOf(['os_error', 'os_log', 'inferred'])),   // Section 4.4, third tranche source
    loopback: oneOf(['proxy_only', 'deny_product']),
  }),
  browser: object({ channel: literal('chrome'), executablePath: optional(nonEmpty), installHelpUrl: nonEmpty, cftAllowed: boolean() }),
  desktop: object({
    available: boolean(), permissions: array(permissionKind), settingsUrls: record(nonEmpty, { key: permissionKind }),
    shortcutModifier: oneOf(['Meta', 'Control']), agentHints: array(nonEmpty),
  }),
  lan: optional(object({ bonjourNameCommand: array(nonEmpty, { minLength: 1 }) })),
}));
