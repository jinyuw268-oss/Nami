// 密钥库（位置 secrets，受保护）的接口与主密钥来源（03 第 9.2、9.3 节）。只写不读：任何路由都不返回密钥值。
import type { ActorRef, EpochMs, PluginId, SecretSlot } from '@product/protocol';

export interface SecretStore {
  /** 写 secret.set。 */
  set(slot: SecretSlot, value: string, actor: ActorRef): Promise<{ fingerprint: string }>;
  /** 写 secret.removed。 */
  remove(slot: SecretSlot, actor: ActorRef): Promise<void>;
  /** 只有元数据；可按前缀列出。 */
  status(prefix?: string): Promise<{ slot: SecretSlot; setAt: EpochMs; fingerprint: string }[]>;
  /** 只给有 secrets.use 能力的内置插件（首版只有模型接入）；值只在回调里可见。 */
  use<T>(slot: SecretSlot, fn: (value: string) => Promise<T>): Promise<T | { missing: true }>;
  /**逐项常量时间比较，只返回命中的密钥位，不交出值。 */
  findByDigest(prefix: 'gateway.device.', digest: string): Promise<SecretSlot | null>;
  /**只读 `ext.${pluginId}${name}`，只给内核。 */
  readPluginSecret(pluginId: PluginId, name: string): Promise<string | null>;
  /** 只给同一插件里的 SecretRedactor 实现用（10 第 4.4 节），不交出密钥本身。 */
  scanner(): { find(text: string): SecretSlot[] };
  health(): { usable: boolean; masterKeySource: MasterKeySourceKind; protectedByOs: boolean; problem?: string };
}

/** 阶段 1 至 9 用 local_file；对外分发前桌面版改 os_keychain；env 只建议用于服务器部署（03 第 9.2 节）。 */
export type MasterKeySourceKind = 'local_file' | 'key_file' | 'env' | 'os_keychain';
export interface MasterKeySource { kind: MasterKeySourceKind; load(): Promise<Uint8Array | { unavailable: string }>; create(): Promise<Uint8Array> }
