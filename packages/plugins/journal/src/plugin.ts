// 内置插件 builtin.journal（02 第 5.1、5.4、7.2 节）：担任受保护位置 journal，装配时第一个启动、最后一个停。
// start 照 01 第 9.1 节第 1、2 步：打开数据目录里的记录 → 核对触发器与最后 1000 条的哈希链，不过就拒绝启动、不自动修复 →
// 从 derived.db 的同版本快照接着推世界状态 → provide 带 appendAs 的执行记录（内核按插件绑 source）。
// 密钥检查和 blob 出口用 secrets 位置的脱敏器：它在 journal 之后启动（02 第 7.2 节），所以每次写入时再取，取不到就不受理写入。
// 写入失败即停：onWriteFailed 由装配处给（记日志、以 JOURNAL_WRITE_FAILED.exitCode 退出），插件自己不退进程。
import path from 'node:path';
import type { BuiltinPlugin, PluginContext, SecretRedactor } from '@product/contracts';
import { createWorldProjection, worldStateSchema } from '@product/projection';
import { coreEventCatalog, type EventCatalog } from '@product/protocol';
import { DerivedStore, checkFactsAtStartup } from './derived/index.js';
import { openBuiltinJournal } from './read/index.js';
import { SqliteJournalStore } from './store/index.js';

export interface JournalPluginOptions {
  onWriteFailed(error: Error): void;
  /** 担任位置的插件 → 事件产生模块（如 test.fake-model → models），给目录核对产生者用；builtin.、test. 开头的按名字认。 */
  modules?: Readonly<Record<string, string>>;
  catalog?: EventCatalog;
}

const VERSION = '0.1.0';

const ROOT_DONE: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);

/** 有没有进行中的根任务（clearAll 用，01 第 6.6 节）：parentId 为 null、状态还没到终点的。 */
export function worldRootTasksRunning(state: { readonly tasks: Readonly<Record<string, { parentId: string | null; status: { value: string } }>> }): boolean {
  return Object.values(state.tasks).some((task) => task.parentId === null && !ROOT_DONE.has(task.status.value));
}

function secretsOf(ctx: PluginContext): SecretRedactor | undefined {
  try {
    return ctx.slot('secrets') ?? undefined;
  } catch {
    // 预期失败：secrets 位置还没人担任时内核的 slot 抛错（02 第 6.3 节），当作密钥检查没就绪。
    return undefined;
  }
}

export function createJournalPlugin(opts: JournalPluginOptions): BuiltinPlugin {
  let close: (() => void) | undefined;
  return {
    manifest: {
      manifestVersion: 1,
      id: 'builtin.journal',
      version: VERSION,
      name: '执行记录',
      description: '只追加的执行记录：写入、查询、订阅、大块内容、服务端的实时推算和快照',
      engines: { host: '^1.0', protocol: [1] },
      contributes: [{ kind: 'slot', slot: 'journal', version: 1 }],
      capabilities: [],
    },
    async start(ctx) {
      const store = SqliteJournalStore.open(ctx.dataDir);
      const checked = checkFactsAtStartup(ctx.dataDir);
      if (!checked.ok) {
        store.close();
        throw new Error(`执行记录启动核对没过，拒绝启动（01 第 9.1 节第 1 步）：${checked.problems.join('；')}`);
      }
      const derived = DerivedStore.open(ctx.dataDir);
      close = () => {
        derived.close();
        store.close();
      };
      const projection = createWorldProjection();
      const journal = await openBuiltinJournal({
        store, clock: ctx.clock, ids: ctx.ids, catalog: opts.catalog ?? coreEventCatalog, projection,
        source: { plugin: 'builtin.journal', version: VERSION }, stagingDir: path.join(ctx.dataDir, 'blobs', 'staging'),
        snapshots: { cache: derived, schema: worldStateSchema }, onWriteFailed: opts.onWriteFailed, redactor: () => secretsOf(ctx), rootTasksRunning: worldRootTasksRunning,
        ...(opts.modules === undefined ? {} : { modules: opts.modules }),
      });
      if (!ctx.provide('journal', journal)) ctx.log.info('journal 位置已绑给别的插件，内置执行记录不担任');
    },
    async stop() {
      close?.();
      close = undefined;
    },
  };
}
