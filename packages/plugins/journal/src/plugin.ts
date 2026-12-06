// Inline Plugins builtin.journal (02 Section 5.1, 5.4, 7.2): To occupy protected positions journal First start when assembly starts, last stop.
// start Follow Section 9.1, step 1, 2: Open the records in the data directory Check the trigger with the last 1,000 Hash chains, but refuse to start without repairing the th--
// From derived.db The same version of the snapshot continues to push the state of the world.provide- Yeah.appendAs Implementation records (kernel tied by plugin)source).
// Key Check and blob Export secrets Position desensitizer: It's in the journal Then it starts (Section 7.2, 02), so it is taken every time it is written, and it is not accepted for writing.
// Could not close temporary folder: %s onWriteFailed By the assembly office (logbook, to JOURNAL_WRITE_FAILED.exitCode Quit) and the plugin does not back down the process.
import path from 'node:path';
import type { BuiltinPlugin, PluginContext, SecretRedactor } from '@product/contracts';
import { createWorldProjection, worldStateSchema } from '@product/projection';
import { coreEventCatalog, type EventCatalog } from '@product/protocol';
import { DerivedStore, checkFactsAtStartup } from './derived/index.js';
import { openBuiltinJournal } from './read/index.js';
import { SqliteJournalStore } from './store/index.js';

export interface JournalPluginOptions {
  onWriteFailed(error: Error): void;
  /** Plugin to serve position → Event Generation Module (e.g.test.fake-model → models (iii) For the creator of the inventory check; builtin., test.First-named.*/
  modules?: Readonly<Record<string, string>>;
  catalog?: EventCatalog;
}

const VERSION = '0.1.0';

const ROOT_DONE: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);

/** Are there ongoing root tasks (in the future)clearAll With, 01 Section 6.6: parentId Yes null It's not even close yet.*/
export function worldRootTasksRunning(state: { readonly tasks: Readonly<Record<string, { parentId: string | null; status: { value: string } }>> }): boolean {
  return Object.values(state.tasks).some((task) => task.parentId === null && !ROOT_DONE.has(task.status.value));
}

function secretsOf(ctx: PluginContext): SecretRedactor | undefined {
  try {
    return ctx.slot('secrets') ?? undefined;
  } catch {
    // Expected failure: secrets The kernel was not in position yet.slot Dropped (02 Section 6.3) and not checked as key.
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
