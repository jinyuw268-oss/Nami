// Context and internal plugins for plugins (02 Section 5.4): kernel start When the test is done, the test is changed to a definite test.
import type { EventDraft, JsonValue, PluginId, PointId, SlotId, TrustLevel } from '@product/protocol';
import type { Journal } from '../journal/index.js';
import type { Clock, IdGenerator, Random } from './clock.js';
import type { ImplOf, ViewOf } from './impls.js';
import type { PluginManifest } from './manifest.js';

export interface PluginContext {
  readonly self: { id: PluginId; version: string; trust: TrustLevel };
  readonly dataDir: string;              // Inline plugin: Data directory root, press 00 subdirectories, used by each of Section 3.7; third party: plugins/<id>/data
  /** Only start (a) The inverted, which must be stated in the list; false It means this location is tied to someone else.*/
  provide<K extends SlotId | PointId>(target: K, impl: ImplOf<K>, contributionId?: string): boolean;
  /** Current incumbent; execute record returns to the written entry for the completed plugin (JournalCore.appendAs From the binding plugin source). */
  slot<K extends SlotId>(id: K): ViewOf<K>;
  /** Current All Realised, Retake It Time, Do Not Save List (Section 5.5).*/
  points<K extends PointId>(id: K): readonly Contributed<ImplOf<K>>[];
  onPointsChanged(id: PointId, fn: () => void): () => void;
  /** Only for the fittings of the position.*/
  remote(id: SlotId): RemoteProvider | null;
  /** Writing log file, not in execution record; past output SecretRedactor It's...log Export*/
  readonly log: Logger;
  readonly clock: Clock;
  readonly random: Random;
  /** Generate keys, salt, iv Use it; random It's re-alignable pseudo-random, not to generate the key. The real source is only at assembly.*/
  readonly secureRandom: { bytes(n: number): Uint8Array };
  readonly ids: IdGenerator;
}

export interface Contributed<T> { plugin: PluginId; id: string; title: string; trust: TrustLevel; meta: JsonValue; impl: T }

export interface RemoteProvider {
  plugin: { id: PluginId; version: string; trust: TrustLevel };
  call(method: string, params: JsonValue, opts?: { signal?: AbortSignal; onChunk?: (c: JsonValue) => void }): Promise<JsonValue>;
  /** The Charter of the Constitution (Signature)JournalCore.appendAs The man who's bound to be the incumbent.source). */
  readonly journal: Journal;
}

export interface BuiltinPlugin {
  manifest: PluginManifest;
  /** Registration; only order of location preceding it (Section 7.2).*/
  start(ctx: PluginContext): Promise<void>;
  /** End event in field when restarting (syntax 01 Section 9.1).*/
  recover?(ctx: PluginContext): Promise<EventDraft[]>;
  /** All assembled, and then restored; this is where the bug is listening.*/
  ready?(): Promise<void>;
  /** Call in reverse order of startup.*/
  stop?(reason: 'service_stopping'): Promise<void>;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Log (11 Section 2.4): one per line JSON (ts, level, plugin, msg, fields), ts and plugin By completion.
 * 02 Only names are given, the shape of the method is tentative. No entire header, the subject of the request (in the form of a letter of intent).CR-13).
 */
export interface Logger {
  debug(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
  info(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
  warn(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
  error(msg: string, fields?: Readonly<Record<string, JsonValue>>): void;
}
