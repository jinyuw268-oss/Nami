// 内核测试用的内置插件替身：每个插件把自己经历的生命周期记进同一个 calls 数组，方便核对顺序。
import type { BuiltinPlugin, PluginContext, PluginManifest, SecretHit, SecretRedactor, SecretStore } from '@product/contracts';
import type { Contribution, EventDraft, PluginId } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, SeededRandom, tempDir } from '@product/testkit';
import { assemblyHash, type KernelOptions, type LogSink } from '../src/index.js';

export interface StubOptions {
  contributes?: Contribution[];
  requires?: PluginManifest['requires'];
  start?: (ctx: PluginContext) => Promise<void> | void;
  recover?: (ctx: PluginContext) => EventDraft[];
  failStart?: string;
}

export function stub(id: PluginId, calls: string[], opts: StubOptions = {}): BuiltinPlugin {
  const manifest: PluginManifest = {
    manifestVersion: 1, id, version: '1.0.0', name: id, description: '内核测试用', engines: { host: '^1.0', protocol: [1] },
    contributes: opts.contributes ?? [], capabilities: [], ...(opts.requires === undefined ? {} : { requires: opts.requires }),
  };
  let ctx: PluginContext | undefined;
  return {
    manifest,
    start: async (given) => {
      calls.push(`start ${id}`);
      ctx = given;
      if (opts.failStart !== undefined) throw new Error(opts.failStart);
      await opts.start?.(given);
    },
    recover: async () => {
      calls.push(`recover ${id}`);
      return ctx === undefined ? [] : (opts.recover?.(ctx) ?? []);
    },
    ready: async () => { calls.push(`ready ${id}`); },
    stop: async () => { calls.push(`stop ${id}`); },
  };
}

export interface Harness { journal: MemoryJournal; clock: FakeClock; journalPlugin: BuiltinPlugin; lines: string[] }

/** 担任执行记录的替身：provide 一个 MemoryJournal（它实现 JournalCore）。 */
export function harness(calls: string[]): Harness {
  const clock = new FakeClock(1_000);
  const journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 1, clock }) });
  const journalPlugin = stub('test.memory-journal', calls, {
    contributes: [{ kind: 'slot', slot: 'journal', version: 1 }],
    start: (ctx) => { ctx.provide('journal', journal); },
  });
  return { journal, clock, journalPlugin, lines: [] };
}

/** 受保护位置的默认担任者。测试只装一部分插件时补上，生命周期不记进用例的 calls（同密钥库替身）。 */
const PROTECTED_DEFAULTS = [
  { slot: 'policy', id: 'builtin.policy' },
  { slot: 'sandbox', id: 'builtin.exec' },
  { slot: 'gateway', id: 'builtin.gateway' },
] as const;

function holds(plugins: readonly BuiltinPlugin[], slot: string): boolean {
  return plugins.some((plugin) => plugin.manifest.contributes.some((item) => item.kind === 'slot' && item.slot === slot));
}

/**
 * 密钥库是受保护位置，没有担任者就拒绝启动：清单里没人担任 secrets 时自动加上 secretsStub（它的生命周期不记进 calls），
 * slots 里没指定的 secrets 指给它。要测“没有密钥库”就传 { secrets: false }。
 * policy、sandbox、gateway 同样：没人担任就补默认担任者的空壳，要测“缺了就拒绝启动”就传 { protectedSlots: false }。
*/
export function kernelOptions(
  h: Harness, plugins: BuiltinPlugin[], slots: KernelOptions['assembly']['assembly']['slots'] = {},
  opts: { secrets?: false; protectedSlots?: false } = {},
): KernelOptions {
  const hasSecrets = holds(plugins, 'secrets');
  const addSecrets = opts.secrets !== false && !hasSecrets && slots.secrets === undefined;
  const protectedStubs = opts.protectedSlots === false ? [] : PROTECTED_DEFAULTS.filter((spec) => slots[spec.slot] === undefined && !holds(plugins, spec.slot))
    .map((spec) => stub(spec.id, [], { contributes: [{ kind: 'slot', slot: spec.slot, version: 1 }] }));
  const all = [...plugins, ...(addSecrets ? [secretsStub([])] : []), ...protectedStubs];
  const assembly = {
    format: 1 as const, revision: 1, updatedAt: 0,
    slots: { journal: 'test.memory-journal' as const, ...(addSecrets ? { secrets: 'test.memory-secrets' as const } : {}), ...slots }, plugins: {},
  };
  const sink: LogSink = { write: (line) => { h.lines.push(line); } };
  return {
    plugins: all, dataDir: tempDir('kernel'), assembly: { assembly, hash: assemblyHash(assembly), source: 'cli' },
    clock: h.clock, random: new SeededRandom(7), secureRandom: { bytes: (n) => new Uint8Array(n) }, ids: new SeededIds({ seed: 2, clock: h.clock }),
    logSink: sink, onLogError: (error) => { throw error; },
  };
}

/** 担任密钥库的最小替身：什么都没存，脱敏原样返回（内核只关心位置有没有担任者，02 第 7.2 节）。 */
export function memorySecrets(): SecretStore & SecretRedactor {
  const none: SecretHit[] = [];
  return {
    version: 'test-1',
    set: async () => ({ fingerprint: '0'.repeat(8) }),
    remove: async () => undefined,
    status: async () => [],
    use: async () => ({ missing: true }),
    findByDigest: async () => null,
    readPluginSecret: async () => null,
    scanner: () => ({ find: () => [] }),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
    check: () => none,
    redact: (text) => ({ value: text, hits: none }),
    redactJson: (value) => ({ value, hits: none }),
    stream: () => ({ push: (chunk) => chunk, flush: () => '', hits: none }),
  };
}

export function secretsStub(calls: string[], opts: StubOptions = {}): BuiltinPlugin {
  return stub('test.memory-secrets', calls, {
    contributes: [{ kind: 'slot', slot: 'secrets', version: 1 }],
    start: opts.start ?? ((ctx) => { ctx.provide('secrets', memorySecrets()); }),
  });
}
