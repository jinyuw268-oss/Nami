// Document Executor on this side of the machine service (06 Section 3.2): Each Agent A long-run file work process, via sandbox starter (channel The #SilkCharlie is a very important tool for the development of the country.
// The file tools are all called by him, and the borders are secured by the system sandbox, not by the process of work.LocalFsDeps.files Go, go, go, go!
//   * Borders change -- change work folders, change settings, implement border rises and drops -- and then turn the old one off, start one up, follow the new strategy; fail to rise or collapse, and call again next time.
//   * Same.Agent The file is queuing: write first and read later, and there will be no requests to be caught in the middle when changing work processes.
//   * To delete, original files to be covered are first being copied by the work process into the temporary storage area; here the extract is checked and stored in a large repository (see also the text box).copy: true I'll make it real later, real cover.
// If you can't get in there, you can lose your savings. Go back.io_error, the original file remains unchanged. The reference is replaced by the library.containsSecret).
// * It's on the border.onceWritable / onceReadable (this approval only) with this call for a separate document work process
//     Write, readable lists are permanent and these are added, and they leave after. The permanent representation process does not include this strategy, nor does it lead to a re-start.
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { BlobStore, Clock, FsContext, FsOp, FsOpResult, IdGenerator, PathRule, SandboxLauncher, SandboxPolicy } from '@product/contracts';
import { NODE_REQUIRED_ARGS, type BlobRef } from '@product/protocol';
import type { FileExecutor } from '../computer.js';
import { sha256Hex } from '../file-common.js';
import { withOncePaths } from '../sandbox/policy.js';
import { ensureScratch, scratchLayout, type ScratchLayout } from '../scratch.js';
import { FileWorkerSession, cutOff, whenAborted } from './client.js';
import { oncePaths } from './once.js';
import { BACKUP_DIR_NAME } from './wire.js';

/** The operation that deletes or covers existing content: save it and change it.*/
const STAGED_OPS: ReadonlySet<FsOp['op']> = new Set(['delete', 'write', 'edit', 'move']);

/** Calculates the strategy for the document work process (06 Section 4.2: without networking, only running the work folder and draft area). The boundary is none No questions.*/
export interface FsWorkerPolicySource {
  policyFor(request: { context: FsContext; scratch: ScratchLayout }): Promise<SandboxPolicy>;
}

export interface FileWorkerExecutorDeps {
  launcher: SandboxLauncher;
  blobs: BlobStore;
  ids: IdGenerator;
  /** Timeout of each operation according to schedule (in thousands of years)FsContext.timeoutMs). */
  clock: Clock;
  /** The true path of the temporary directory of the system (the draft area is below it).*/
  tempRoot: string;
  policy: FsWorkerPolicySource;
  /**
   * How does the process start: Node Executable documents and entry scripts (for the Platform list)runtime.node It's packed.file-worker The entrance.
   * Start parameters spell here: mandatory Node Parameters (%2)NODE_REQUIRED_ARGS Section 9.1) in front, then script, and finally back up the temporary directory.
   */
  worker: { node: string; script: string };
}

interface Live { fingerprint: string; session: FileWorkerSession }

function failed(message: string): FsOpResult {
  return { ok: false, error: 'io_error', message };
}

export class FileWorkerExecutor implements FileExecutor {
  readonly #deps: FileWorkerExecutorDeps;
  readonly #live = new Map<string, Live>();
  readonly #gates = new Map<string, Promise<void>>();

  constructor(deps: FileWorkerExecutorDeps) {
    this.#deps = deps;
  }

  /**
 * context.signal Triggered or crossed.context.timeoutMs This time it is invalidated: the non-issuance process is still in line, and the non-issuance has been sent out;
 * Keep the work process.
*/
  async execute(op: FsOp, context: FsContext): Promise<FsOpResult> {
    const cutoff = this.#cutoff(context);
    if (cutoff.signal.aborted) {
      cutoff.dispose();
      return cutOff(cutoff.signal);
    }
    const agent = context.agentId;
    const before = this.#gates.get(agent) ?? Promise.resolve();
    let release: () => void = () => undefined;
    this.#gates.set(agent, new Promise<void>((resolve) => { release = resolve; }));
    try {
      const turn = await Promise.race([before.then(() => 'go' as const), whenAborted(cutoff.signal).then(() => 'cut' as const)]);
      if (turn === 'cut') {
        // The one that's not in the second place, the one that's done before is given to the back.
        void before.then(release);
        return cutOff(cutoff.signal);
      }
      try {
        return await this.#executeNow(op, context, cutoff.signal);
      } finally {
        release();
      }
    } finally {
      cutoff.dispose();
    }
  }

  /** Caller signal and timeoutMs The first one is a piece of paper that is not available to anyone.reason Name which one.*/
  #cutoff(context: FsContext): { signal: AbortSignal; dispose(): void } {
    const cut = new AbortController();
    const timer = new AbortController();
    const outer = context.signal;
    const onAbort = (): void => { cut.abort('取消了'); };
    if (outer?.aborted === true) onAbort();
    else outer?.addEventListener('abort', onAbort, { once: true });
    const limit = context.timeoutMs;
    if (limit !== undefined && !cut.signal.aborted) {
      const watch = async (): Promise<void> => {
        try {
          await this.#deps.clock.sleep(limit, timer.signal);
        } catch {
          // Expected failure: the operation was terminated and the timing cancelled, sleep To refuse to close the scene.
          return;
        }
        cut.abort(`超过 ${limit} 毫秒没做完`);
      };
      // The difference is that the time is running out of the backstage, and the time is not the time to go.dispose Cancel
      void watch();
    }
    return {
      signal: cut.signal,
      dispose: () => {
        timer.abort();
        outer?.removeEventListener('abort', onAbort);
      },
    };
  }

  /** This.Agent The work process is not going to be completed (end of assignment, end of assignment, end of assignment).Agent Deleted.*/
  async release(agentId: string): Promise<void> {
    const live = this.#live.get(agentId);
    this.#live.delete(agentId);
    if (live !== undefined) await live.session.close();
  }

  /** When the service stops: Take it all.*/
  async closeAll(): Promise<void> {
    await Promise.all([...this.#live.keys()].map((agentId) => this.release(agentId)));
  }

  async #executeNow(op: FsOp, context: FsContext, signal: AbortSignal): Promise<FsOpResult> {
    const scratch = scratchLayout(this.#deps.tempRoot, context.agentId);
    await ensureScratch(scratch);
    const backupDir = join(scratch.tmp, BACKUP_DIR_NAME);
    const once = oncePaths(context.boundary);
    // Unlock completely (sandbox none There is no list, the resident process can write anything... and there are sandboxes and this time there are multiple paths before another one-off process can start.
    if (context.boundary.sandbox === 'enforce' && (once.writable.length > 0 || once.readable.length > 0)) {
      return this.#once(op, context, signal, scratch, backupDir, once);
    }
    const found = await this.#sessionFor(context, scratch, backupDir);
    if ('failure' in found) return found.failure;
    return this.#run(found.session, context.workspace, op, signal, backupDir);
  }

  /**
   * Press this call (%1)context.toolCallId Start a file process, close it.
   * # Not in #live The strategy of the permanent process remains the same and will not be turned off.
   * The subject of the startup note is still fs_worker (LaunchRequest Not yet.toolCallId, contract fields etc.E).
   */
  async #once(
    op: FsOp, context: FsContext, signal: AbortSignal, scratch: ScratchLayout, backupDir: string,
    once: { writable: PathRule[]; readable: PathRule[] },
  ): Promise<FsOpResult> {
    let policy: SandboxPolicy;
    try {
      policy = withOncePaths(await this.#deps.policy.policyFor({ context, scratch }), once);
    } catch (error) {
      return failed(`文件工作进程启动失败：${error instanceof Error ? error.message : String(error)}`);
    }
    const opened = await this.#open(context, backupDir, 'enforce', policy);
    if ('failure' in opened) return opened.failure;
    try {
      return await this.#run(opened.session, context.workspace, op, signal, backupDir);
    } finally {
      await opened.session.close();
    }
  }

  async #sessionFor(context: FsContext, scratch: ScratchLayout, backupDir: string): Promise<{ session: FileWorkerSession } | { failure: FsOpResult }> {
    const enforce = context.boundary.sandbox === 'enforce';
    const policy = enforce ? await this.#deps.policy.policyFor({ context, scratch }) : undefined;
    const fingerprint = policy === undefined ? 'none' : JSON.stringify(policy);
    const current = this.#live.get(context.agentId);
    if (current !== undefined && current.fingerprint === fingerprint && !current.session.dead) return { session: current.session };
    if (current !== undefined) {
      this.#live.delete(context.agentId);
      await current.session.close();
    }
    const opened = await this.#open(context, backupDir, enforce ? 'enforce' : 'none', policy);
    if ('failure' in opened) return opened;
    this.#live.set(context.agentId, { fingerprint, session: opened.session });
    return opened;
  }

  async #open(
    context: FsContext, backupDir: string, sandbox: 'enforce' | 'none', policy: SandboxPolicy | undefined,
  ): Promise<{ session: FileWorkerSession } | { failure: FsOpResult }> {
    const { worker } = this.#deps;
    try {
      const process = await this.#deps.launcher.launch({
        runId: this.#deps.ids.next('run'), program: worker.node, args: [...NODE_REQUIRED_ARGS, worker.script, backupDir], cwd: context.workspace,
        sandbox, ...(policy === undefined ? {} : { policy }),
        env: {}, stdio: 'channel', subject: { kind: 'fs_worker', agentId: context.agentId },
      });
      return { session: new FileWorkerSession(process) };
    } catch (error) {
      return { failure: failed(`文件工作进程启动失败：${error instanceof Error ? error.message : String(error)}`) };
    }
  }

  /** It's gonna change what's in it: first.stage♪ The library will be successful ♪commit The rest of the time.*/
  async #run(session: FileWorkerSession, workspace: string, op: FsOp, signal: AbortSignal, backupDir: string): Promise<FsOpResult> {
    if (!STAGED_OPS.has(op.op)) return session.call(workspace, op, signal);
    const staged = await session.call(workspace, op, signal, 'stage');
    if (!staged.ok) return staged;
    if (signal.aborted) {
      await discard(backupDir, staged.effects?.backups ?? []);
      return cutOff(signal);
    }
    const ingested = await this.#ingest(staged, backupDir);
    if (!ingested.ok) return ingested.failure;
    if (signal.aborted) return cutOff(signal);
    const done = await session.call(workspace, op, signal, 'commit');
    if (!done.ok || !staged.ok) return done;
    return attach(op.op, done, staged, ingested.refs);
  }

  /**
   * Save the backup of the work process in a large content library.discard Retention file (delete the draft section) and caller no longer commit.
   * These papers are not.BlobStore.stage () Script: temporary storage area in the draft area that can be entered in the sandbox, data catalogue stage () Incomplete work process.
   * Losing them is exactly what Section 3.3 says.discard ().
   */
  async #ingest(result: Extract<FsOpResult, { ok: true }>, backupDir: string): Promise<{ ok: true; refs: BlobRef[] } | { ok: false; failure: FsOpResult }> {
    const staged = result.effects?.backups ?? [];
    if (staged.length === 0) return { ok: true, refs: [] };
    const stored = new Map<string, BlobRef>();
    try {
      for (const item of staged) {
        if (stored.has(item.hash)) continue;
        const bytes = await readFile(join(backupDir, item.hash));
        // Save directory in Agent The draft section that you can write: The summary is not right or has been moved, not as a backup, and the original file is still intact.
        if (sha256Hex(bytes) !== item.hash) {
          await discard(backupDir, staged);
          return { ok: false, failure: failed(`备份的摘要对不上，没有存：${item.hash}；原文件没有改动`) };
        }
        stored.set(item.hash, await this.#deps.blobs.put(bytes, item.mime, { copy: true }));
      }
    } catch (error) {
      await discard(backupDir, staged);
      const reason = error instanceof Error ? error.message : String(error);
      return { ok: false, failure: failed(`备份没能存进记录（${reason}）；原文件没有改动`) };
    }
    await discard(backupDir, staged);
    const refs = staged.flatMap((item) => { const ref = stored.get(item.hash); return ref === undefined ? [] : [ref]; });
    return { ok: true, refs };
  }
}

/** Remove the backup left in the draft section. Repeat, no error.*/
async function discard(backupDir: string, staged: readonly { hash: string }[]): Promise<void> {
  for (const item of staged) await rm(join(backupDir, item.hash), { force: true });
}

function attach(op: FsOp['op'], done: Extract<FsOpResult, { ok: true }>, staged: Extract<FsOpResult, { ok: true }>, refs: readonly BlobRef[]): FsOpResult {
  const effects = done.effects ?? { created: [], modified: [], deleted: [] };
  const withBackups = refs.length === 0 ? effects : { ...effects, backups: [...refs] };
  // Deleted backedUp / notBackedUp The first paragraph is fine; the second paragraph is only for deletion, not for it.data
  if (op === 'delete') return { ...done, data: staged.data, effects: withBackups };
  if (refs.length === 0) return done;
  return { ...done, effects: withBackups };
}
