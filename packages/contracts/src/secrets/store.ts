// Key Library (location)secrets. Write-not: No route returns the key.
import type { ActorRef, EpochMs, PluginId, SecretSlot } from '@product/protocol';

export interface SecretStore {
  /** Write secret.set. */
  set(slot: SecretSlot, value: string, actor: ActorRef): Promise<{ fingerprint: string }>;
  /** Write secret.removed. */
  remove(slot: SecretSlot, actor: ActorRef): Promise<void>;
  /** Only metadata; listable by prefix.*/
  status(prefix?: string): Promise<{ slot: SecretSlot; setAt: EpochMs; fingerprint: string }[]>;
  /** Only for the ones that do.secrets.use The built-in plugins for capabilities (first version only model access); values are only visible in the back.*/
  use<T>(slot: SecretSlot, fn: (value: string) => Promise<T>): Promise<T | { missing: true }>;
  /**Compare the constant time, return only to the key in the life, and do not give up the value.*/
  findByDigest(prefix: 'gateway.device.', digest: string): Promise<SecretSlot | null>;
  /**Read-only `ext.${pluginId}${name}`Only to the core.*/
  readPluginSecret(pluginId: PluginId, name: string): Promise<string | null>;
  /** Only for the same plugin.SecretRedactor Achieve use (10 Section 4.4) without handing over the key itself.*/
  scanner(): { find(text: string): SecretSlot[] };
  health(): { usable: boolean; masterKeySource: MasterKeySourceKind; protectedByOs: boolean; problem?: string };
}

/** Stages 1 to 9 local_file;improving desktop versions before external distribution os_keychain; env Only recommended for server deployment (Section 9.2).*/
export type MasterKeySourceKind = 'local_file' | 'key_file' | 'env' | 'os_keychain';
export interface MasterKeySource { kind: MasterKeySourceKind; load(): Promise<Uint8Array | { unavailable: string }>; create(): Promise<Uint8Array> }
