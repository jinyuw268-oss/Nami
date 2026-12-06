// Packing list (02 Section 7.1, 7.4), management operation and list of plug-ins (Section 8.1). I confirm that two messages from the channel (Section 8.2) are pipe messages, and that protocol It's...pipe/.
// Two levels of trust for third parties protocol It's...TrustLevel Get rid of it.builtin,02's change of name (sandboxed → third_party♪ I'm gonna be fine ♪protocol Come on.
// The assembly in the record.RecordedAssembly, AssemblyStamp And the type of capacity, the type of contribution is protocol (plugin.:: Data on events, P1-06), here quote.
import type {
  ActorRef, Capability, CapabilityId, Contribution, EpochMs, GrantedCapability, JsonValue, PluginId, SlotId, TrustLevel,
} from '@product/protocol';

/** <Data Catalogue > /assembly.json: This machine service reads it before it knows who's in charge of the positions. Only the kernel writes it.*/
export interface Assembly {
  format: 1;
  revision: number;                       // Add one for each change
  updatedAt: EpochMs;
  slots: Partial<Record<SlotId, PluginId>>;    // Unwritten position is assumed by default holder
  slotConfig?: Partial<Record<SlotId, Record<string, JsonValue>>>;   // , e.g.gateway It's...stream.primeBytes (5.7)
  plugins: Record<PluginId, InstalledPlugin>;  // Third-party plugin only
}

export interface InstalledPlugin {
  version: string;
  packageDigest: string;                  // SHA-256 64-bit lowercase hexadecimal.
  manifestHash: string;                   // Ibid.
  trust: Exclude<TrustLevel, 'builtin'>;
  enabled: boolean;
  granted: GrantedCapability[];
  declinedOptional: { cap: CapabilityId; at: EpochMs }[];
  settings: Record<string, JsonValue>;    // settings for non-keys; key in key library ext.<id> / Down
  source: { kind: 'folder' | 'tgz'; name: string };   // Only the name of the file or folder
  installedAt: EpochMs;
}

/** Management Operations (Section 8.1); Types and protocol It's...AdminActionKind One for each.*/
export type AdminAction =
  | { kind: 'install'; stagingId: string }                 // I'm sorry.
  | { kind: 'uninstall'; plugin: PluginId; removeData: boolean }
  | { kind: 'replace_slot'; slot: SlotId; to: PluginId }
  | { kind: 'set_trust'; plugin: PluginId; trust: Exclude<TrustLevel, 'builtin'> }
  | { kind: 'grant' | 'revoke'; plugin: PluginId; caps: Capability[] }
  | { kind: 'set_enabled'; plugin: PluginId; enabled: boolean }
  | { kind: 'set_settings'; plugin: PluginId; values: Record<string, JsonValue> }
  | { kind: 'accept_assembly' }
  | { kind: 'journal_clear_all' };                          // Clear all history

/** Only desktop session route (08) for the main interface.execute The inside goes through the 8.2.*/
export interface PluginAdmin {
  list(): Promise<InstalledPluginView[]>;                  // Query for 08 plugin.list (GET /plugins)
  preview(action: AdminAction): Promise<AdminPreview>;
  /** ctx: Who did it; commandId It's the key to this command that interfaces the machine.corr. */
  execute(action: AdminAction, session: { scope: 'desktop' }, ctx: { actor: ActorRef; commandId?: string }): Promise<{ ok: true } | { ok: false; reason: string }>;
}

/** kernel generation, interface as it is; PHP system dialogue box using a personal confirmation channel.*/
export interface AdminPreview {
  title: string;
  body: string[];
  level: 'normal' | 'high' | 'highest';
  needsOwnerConfirm: boolean;
  restartRequired: boolean;
  added?: string[];
  removed?: string[];
}

/** Line of the plugin page, directly from assembly list and operational status, not extrapolated from execution record.*/
export interface InstalledPluginView {
  plugin: PluginId;
  version: string;
  name: string;                                             // The text in the list, written by third parties, 07, by external content
  description: string;
  builtin: boolean;                                         // Product Bringing(4.2)
  trust: TrustLevel;
  enabled: boolean;
  granted: GrantedCapability[];                             // Inline plugins are not checked if the list is properly maintained (2.2)
  declinedOptional: { cap: CapabilityId; at: EpochMs }[];
  contributes: Contribution[];                              // Contribution of inventory statements
  holding: SlotId[];                                        // Positions actually held
  state: 'stopped' | 'starting' | 'active' | 'backoff' | 'stopping' | 'disabled';   // 6.1;inline plugins as active
  lastFailure?: { stage: string; kind: string; message: string; at: EpochMs };     // Last time this service started
  settings?: Record<string, JsonValue>;                     // third party only; settings for non-keys
  source?: { kind: 'folder' | 'tgz'; name: string };        // Only third parties.
  installedAt?: EpochMs;                                    // Only third parties.
}
