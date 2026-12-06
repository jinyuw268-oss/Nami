// 本机服务这一侧的文件执行器（06 第 3.2 节）：每个 Agent 一个长期运行的文件工作进程，经沙箱启动器（channel）起在系统沙箱里，
// 文件工具的调用都交给它做，边界由系统沙箱守，不靠工作进程自觉。接在 LocalFsDeps.files 上。
//   * 边界（策略）变了——换了工作文件夹、设置改了、执行边界升降——就关掉旧的、按新策略起一个；起不来或中途崩了，下一次调用重新起。
//   * 同一个 Agent 的文件调用排队：先写后读读得到，换工作进程时也不会有请求夹在中间。
//   * 要删、要盖的原文件先由工作进程拷进暂存区；这里校验摘要、存进大块内容库（copy: true）以后才让它真删、真盖。
// 存不进去就丢掉暂存、回 io_error，原文件不动。引用换成库给的（含 containsSecret）。
// * 边界上带了 onceWritable / onceReadable（只这一次的批准）时，按这一次调用另起一个文件工作进程
//     可写、可读清单是常驻的再加上这几条，做完就退。常驻进程不放进这次的策略、也不因此重起。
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

/** 会删掉或盖掉已有内容的操作：先暂存再改。 */
const STAGED_OPS: ReadonlySet<FsOp['op']> = new Set(['delete', 'write', 'edit', 'move']);

/** 给文件工作进程算策略（06 第 4.2 节：不联网、只能运行自己、写工作文件夹和草稿区）。边界为 none 的不问。 */
export interface FsWorkerPolicySource {
  policyFor(request: { context: FsContext; scratch: ScratchLayout }): Promise<SandboxPolicy>;
}

export interface FileWorkerExecutorDeps {
  launcher: SandboxLauncher;
  blobs: BlobStore;
  ids: IdGenerator;
  /** 每次操作的超时照它排定（FsContext.timeoutMs）。 */
  clock: Clock;
  /** 系统临时目录的真实路径（草稿区放在它下面）。 */
  tempRoot: string;
  policy: FsWorkerPolicySource;
  /**
   * 工作进程怎么起：Node 可执行文件和入口脚本（平台清单的 runtime.node、打包出的 file-worker 入口）。
   * 启动参数由这里拼：必带的 Node 参数（NODE_REQUIRED_ARGS，11 第 9.1 节）在前，然后是脚本，最后是备份暂存目录。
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
 * context.signal 触发或过了 context.timeoutMs，这一次就作废：还在排队的不发给工作进程，已经发出去的不再等；
 * 工作进程留着（它按到达的先后一个一个做，后面的照样排在它后面）。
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
        // 不等：作废的这一个不占轮次，前一个做完就直接让给后面的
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

  /** 调用方的 signal 和 timeoutMs 合成一个：哪个先到都作废，reason 写明是哪一个。 */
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
          // 预期失败：操作先结束，计时被取消，sleep 以拒绝收场
          return;
        }
        cut.abort(`超过 ${limit} 毫秒没做完`);
      };
      // 不等：计时在后台走，dispose 时取消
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

  /** 这个 Agent 的工作进程不要了（委派结束、Agent 被删）。 */
  async release(agentId: string): Promise<void> {
    const live = this.#live.get(agentId);
    this.#live.delete(agentId);
    if (live !== undefined) await live.session.close();
  }

  /** 服务停下时：全部收掉。 */
  async closeAll(): Promise<void> {
    await Promise.all([...this.#live.keys()].map((agentId) => this.release(agentId)));
  }

  async #executeNow(op: FsOp, context: FsContext, signal: AbortSignal): Promise<FsOpResult> {
    const scratch = scratchLayout(this.#deps.tempRoot, context.agentId);
    await ensureScratch(scratch);
    const backupDir = join(scratch.tmp, BACKUP_DIR_NAME);
    const once = oncePaths(context.boundary);
    // 完全放开（sandbox none）没有清单可加，常驻进程已经什么都能写。有沙箱、并且这一次多了路径，才另起一次性进程。
    if (context.boundary.sandbox === 'enforce' && (once.writable.length > 0 || once.readable.length > 0)) {
      return this.#once(op, context, signal, scratch, backupDir, once);
    }
    const found = await this.#sessionFor(context, scratch, backupDir);
    if ('failure' in found) return found.failure;
    return this.#run(found.session, context.workspace, op, signal, backupDir);
  }

  /**
   * 按这一次调用（context.toolCallId）起一个文件工作进程，做完就关。
   * 不放进 #live：常驻进程的策略指纹不变，也不会被关掉。
   * 启动说明的主体仍是 fs_worker（LaunchRequest 上还没有 toolCallId，契约字段等 E）。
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

  /** 会改掉已有内容的：先 stage，入库成功再 commit。其余一次做完。 */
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
   * 把工作进程暂存的备份存进大块内容库。失败就 discard 暂存文件（删掉草稿区里的那份），调用方不再 commit。
   * 这些文件不是 BlobStore.stage() 的句柄：暂存区在沙箱写得进的草稿区，数据目录的 stage() 工作进程写不进。
   * 丢掉它们就是 06 第 3.3 节说的 discard()。
   */
  async #ingest(result: Extract<FsOpResult, { ok: true }>, backupDir: string): Promise<{ ok: true; refs: BlobRef[] } | { ok: false; failure: FsOpResult }> {
    const staged = result.effects?.backups ?? [];
    if (staged.length === 0) return { ok: true, refs: [] };
    const stored = new Map<string, BlobRef>();
    try {
      for (const item of staged) {
        if (stored.has(item.hash)) continue;
        const bytes = await readFile(join(backupDir, item.hash));
        // 暂存目录在 Agent 能写的草稿区里：摘要对不上就是被人动过，不当成备份存，原文件也不动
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

/** 删掉草稿区里暂存的备份。重复删不出错。 */
async function discard(backupDir: string, staged: readonly { hash: string }[]): Promise<void> {
  for (const item of staged) await rm(join(backupDir, item.hash), { force: true });
}

function attach(op: FsOp['op'], done: Extract<FsOpResult, { ok: true }>, staged: Extract<FsOpResult, { ok: true }>, refs: readonly BlobRef[]): FsOpResult {
  const effects = done.effects ?? { created: [], modified: [], deleted: [] };
  const withBackups = refs.length === 0 ? effects : { ...effects, backups: [...refs] };
  // 删除的 backedUp / notBackedUp 在第一段就算好了；第二段只负责删，不能拿它的 data
  if (op === 'delete') return { ...done, data: staged.data, effects: withBackups };
  if (refs.length === 0) return done;
  return { ...done, effects: withBackups };
}
