// 装配清单（02 第 7.1、7.4 节）、管理操作与已装插件列表（8.1 节）。本人确认通道的两条消息（8.2 节）是管道消息，在 protocol 的 pipe/。
// 第三方的两个信任等级取 protocol 的 TrustLevel 去掉 builtin，02 的改名（sandboxed → third_party）随 protocol 跟上。
// 记录里的装配 RecordedAssembly、AssemblyStamp 与能力、贡献的类型在 protocol（plugin.* 事件的数据，P1-06），这里引用。
import type {
  ActorRef, Capability, CapabilityId, Contribution, EpochMs, GrantedCapability, JsonValue, PluginId, SlotId, TrustLevel,
} from '@product/protocol';

/** <数据目录>/assembly.json：本机服务先读它，才知道各位置由谁担任。只有内核写它。 */
export interface Assembly {
  format: 1;
  revision: number;                       // 每次改动加一
  updatedAt: EpochMs;
  slots: Partial<Record<SlotId, PluginId>>;    // 没写的位置由默认担任者担任
  slotConfig?: Partial<Record<SlotId, Record<string, JsonValue>>>;   // 位置的配置项，例如 gateway 的 stream.primeBytes（5.7）
  plugins: Record<PluginId, InstalledPlugin>;  // 只列第三方插件
}

export interface InstalledPlugin {
  version: string;
  packageDigest: string;                  // SHA-256 的 64 位小写十六进制，算法见 11.4
  manifestHash: string;                   // 同上
  trust: Exclude<TrustLevel, 'builtin'>;
  enabled: boolean;
  granted: GrantedCapability[];
  declinedOptional: { cap: CapabilityId; at: EpochMs }[];
  settings: Record<string, JsonValue>;    // 非密钥的设置；密钥在密钥库的 ext.<id>/ 下
  source: { kind: 'folder' | 'tgz'; name: string };   // 只记文件或文件夹的名字
  installedAt: EpochMs;
}

/** 管理操作（8.1 节）；种类与 protocol 的 AdminActionKind 一一对应。 */
export type AdminAction =
  | { kind: 'install'; stagingId: string }                 // 含升级、降级
  | { kind: 'uninstall'; plugin: PluginId; removeData: boolean }
  | { kind: 'replace_slot'; slot: SlotId; to: PluginId }
  | { kind: 'set_trust'; plugin: PluginId; trust: Exclude<TrustLevel, 'builtin'> }
  | { kind: 'grant' | 'revoke'; plugin: PluginId; caps: Capability[] }
  | { kind: 'set_enabled'; plugin: PluginId; enabled: boolean }
  | { kind: 'set_settings'; plugin: PluginId; values: Record<string, JsonValue> }
  | { kind: 'accept_assembly' }
  | { kind: 'journal_clear_all' };                          // 清空全部历史

/** 只给本机接口的桌面会话路由用（08）。需要本人确认的，由内核在 execute 里自己走 8.2 节的通道。 */
export interface PluginAdmin {
  list(): Promise<InstalledPluginView[]>;                  // 08 的查询 plugin.list（GET /plugins）
  preview(action: AdminAction): Promise<AdminPreview>;
  /** ctx：是谁做的；commandId 是本机接口这次命令的幂等键，写进事件的 corr。 */
  execute(action: AdminAction, session: { scope: 'desktop' }, ctx: { actor: ActorRef; commandId?: string }): Promise<{ ok: true } | { ok: false; reason: string }>;
}

/** 内核生成，界面原样显示；走本人确认通道的也原样进系统对话框。 */
export interface AdminPreview {
  title: string;
  body: string[];
  level: 'normal' | 'high' | 'highest';
  needsOwnerConfirm: boolean;
  restartRequired: boolean;
  added?: string[];
  removed?: string[];
}

/** 插件页的一行，按装配清单和运行状态直接给，不从执行记录推算。 */
export interface InstalledPluginView {
  plugin: PluginId;
  version: string;
  name: string;                                             // 清单里的，第三方写的文字，07 按外部内容显示
  description: string;
  builtin: boolean;                                         // 产品自带（4.2）
  trust: TrustLevel;
  enabled: boolean;
  granted: GrantedCapability[];                             // 内置插件为清单照实列的，不受检查（2.2）
  declinedOptional: { cap: CapabilityId; at: EpochMs }[];
  contributes: Contribution[];                              // 清单声明的贡献
  holding: SlotId[];                                        // 实际担任的位置
  state: 'stopped' | 'starting' | 'active' | 'backoff' | 'stopping' | 'disabled';   // 6.1；内置插件为 active
  lastFailure?: { stage: string; kind: string; message: string; at: EpochMs };     // 本机服务启动以来最近一次
  settings?: Record<string, JsonValue>;                     // 只有第三方；非密钥的设置值
  source?: { kind: 'folder' | 'tgz'; name: string };        // 只有第三方
  installedAt?: EpochMs;                                    // 只有第三方
}
