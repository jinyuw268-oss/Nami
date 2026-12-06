// 插件上下文与内置插件（02 第 5.4 节）：内核在 start 时交给每个插件；时钟、随机数、标识生成器由装配根注入，测试时换成确定的。
import type { EventDraft, JsonValue, PluginId, PointId, SlotId, TrustLevel } from '@product/protocol';
import type { Journal } from '../journal/index.js';
import type { Clock, IdGenerator, Random } from './clock.js';
import type { ImplOf, ViewOf } from './impls.js';
import type { PluginManifest } from './manifest.js';

export interface PluginContext {
  readonly self: { id: PluginId; version: string; trust: TrustLevel };
  readonly dataDir: string;              // 内置插件：数据目录根，按 00 第 3.7 节各用各的子目录；第三方：plugins/<id>/data
  /** 只能在 start 里调，必须在清单里声明过；false 表示这个位置绑给了别人。 */
  provide<K extends SlotId | PointId>(target: K, impl: ImplOf<K>, contributionId?: string): boolean;
  /** 当前担任者；执行记录返回盖好本插件章的写入口（JournalCore.appendAs 绑定本插件的 source）。 */
  slot<K extends SlotId>(id: K): ViewOf<K>;
  /** 当前全部实现，用时再取，不保存列表（5.5 节）。 */
  points<K extends PointId>(id: K): readonly Contributed<ImplOf<K>>[];
  onPointsChanged(id: PointId, fn: () => void): () => void;
  /** 只给该位置的适配层用。 */
  remote(id: SlotId): RemoteProvider | null;
  /** 写日志文件，不进执行记录；输出前过 SecretRedactor 的 log 出口。 */
  readonly log: Logger;
  readonly clock: Clock;
  readonly random: Random;
  /** 生成密钥、盐、iv 用；random 是可重放的伪随机，不能拿来生成密钥。真实来源只在装配处。 */
  readonly secureRandom: { bytes(n: number): Uint8Array };
  readonly ids: IdGenerator;
}

export interface Contributed<T> { plugin: PluginId; id: string; title: string; trust: TrustLevel; meta: JsonValue; impl: T }

export interface RemoteProvider {
  plugin: { id: PluginId; version: string; trust: TrustLevel };
  call(method: string, params: JsonValue, opts?: { signal?: AbortSignal; onChunk?: (c: JsonValue) => void }): Promise<JsonValue>;
  /** 盖担任者的章（JournalCore.appendAs 绑定担任者的 source）。 */
  readonly journal: Journal;
}

export interface BuiltinPlugin {
  manifest: PluginManifest;
  /** 登记；只能使用顺序在它之前的位置（7.2 节）。 */
  start(ctx: PluginContext): Promise<void>;
  /** 重启时补本领域的结束事件（语义归 01 第 9.1 节）。 */
  recover?(ctx: PluginContext): Promise<EventDraft[]>;
  /** 全部装配、恢复完成后；本机接口在这里才开始监听。 */
  ready?(): Promise<void>;
  /** 按启动的逆序调用。 */
  stop?(reason: 'service_stopping'): Promise<void>;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * 日志（11 第 2.4 节）：每行一个 JSON（ts、level、plugin、msg、fields），ts 与 plugin 由实现填。
 * 02 只给了名字，方法的形状暂定。不传整个请求头、请求对象（CR-13）。
 */
export interface Logger {
  debug(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
  info(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
  warn(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
  error(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
}
