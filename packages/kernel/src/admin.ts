// 管理操作里走本人确认通道的三种（02 第 8.1、8.2 节；PluginAdmin 由内核实现）：换受保护位置的担任者、认可漂移的清单、清空全部历史。
// 对话框的标题和正文由这里生成，末尾都带“没发起就点取消”；拒绝、过期写 service.owner_confirm_declined
// 关联号取这次命令的 commandId；没送到你面前的（busy、unavailable）不写事件，由本机接口回 409。
import type { Journal, JournalCore } from '@product/contracts';
import type {
  ActorRef, AdminActionKind, AssemblyDifference, AssemblyStamp, ConfirmLevel, ConfirmedVia, PluginAssemblyDriftData, PluginId, PluginRef,
  RecordedAssembly, RunMode, SlotId, TrustLevel,
} from '@product/protocol';
import type { ConfirmOutcome, OwnerConfirmAsk } from './channel/index.js';

/** 失败的原因即 08 回的码（409）；unsupported 是这次没做的管理操作。 */
export type AdminFailure =
  | 'owner_declined' | 'owner_confirm_expired' | 'owner_confirm_busy' | 'owner_confirm_unavailable' | 'root_tasks_running'
  | 'insufficient_scope' | 'assembly.no_drift' | 'assembly.read_only' | 'assembly.unknown_provider' | 'unsupported';
export type AdminResult = { ok: true } | { ok: false; reason: AdminFailure };

export interface AdminContext { actor: ActorRef; commandId?: string }

/** 内核手上的装配，管理操作经它读和改。 */
export interface AdminAssembly {
  drift(): PluginAssemblyDriftData | null;
  /** 认可时按 RecordedAssembly 的形状从装配清单取（02 第 7.4 节）。 */
  recorded(): RecordedAssembly;
  /** plugin.assembly_accepted 落盘后：放行扣留的，组件报告不再标漂移。 */
  release(): void;
  /** 位置现在的担任者、要换上的担任者；换上的不在生产清单里、或没声明这个位置是 undefined。 */
  current(slot: SlotId): { ref: PluginRef & { trust: TrustLevel }; protected: boolean; title: string };
  candidate(slot: SlotId, to: PluginId): (PluginRef & { trust: TrustLevel }) | undefined;
  /** 装配清单是 --assembly 给的（只读）时为 false。 */
  writable(): boolean;
  /** 写回装配清单（修订号加一），返回新的戳；下次启动生效。 */
  replace(slot: SlotId, to: PluginId): AssemblyStamp;
}

export interface AdminDeps {
  readonly mode: RunMode;
  confirm(ask: OwnerConfirmAsk): Promise<ConfirmOutcome>;
  /** 内核绑好 builtin.kernel 的写入口。 */
  readonly journal: Pick<Journal, 'append'>;
  readonly clearAll: JournalCore['clearAll'];
  readonly assembly: AdminAssembly;
}

export type OwnerAction = { kind: 'replace_slot'; slot: SlotId; to: PluginId } | { kind: 'accept_assembly' } | { kind: 'journal_clear_all' };

const NOT_YOU = '如果你刚才没有在桌面窗口里发起这个操作，请点取消。';
const KERNEL: ActorRef = { kind: 'system', module: 'kernel' };

const fail = (reason: AdminFailure): AdminResult => ({ ok: false, reason });

function describeHeld(held: AssemblyDifference[]): string[] {
  if (held.length === 0) return ['没有被扣留的东西，只是装配清单与记录里的不一致（例如上次保存被打断）。'];
  return ['认可后放行下面这些被扣留的改动：', ...held.map((d) => `· ${'plugin' in d ? d.plugin : d.slot}：${d.what}`)];
}

export class OwnerAdmin {
  readonly #deps: AdminDeps;

  constructor(deps: AdminDeps) {
    this.#deps = deps;
  }

  /** ctx：是谁做的、本机接口这次命令的 commandId（PluginAdmin.execute 的第三个参数）。 */
  async execute(action: OwnerAction, session: { scope: string }, ctx: AdminContext): Promise<AdminResult> {
    if (session.scope !== 'desktop') return fail('insufficient_scope');
    switch (action.kind) {
      case 'journal_clear_all': return this.#clearAll(ctx);
      case 'accept_assembly': return this.#accept(ctx);
      case 'replace_slot': return this.#replace(action.slot, action.to, ctx);
    }
  }

  async #clearAll(ctx: AdminContext): Promise<AdminResult> {
    const confirmed = await this.#ask('journal_clear_all', ctx, 'highest', '清空全部历史', [
      '会删掉：全部任务的记录、截图、文件副本、模型上下文。',
      '会保留：Agent、团队模板、授权、设置、插件、设备，以及插件的安装和授权记录。',
      '清空后不可恢复。', NOT_YOU,
    ]);
    if (!confirmed.ok) return confirmed;
    const cleared = await this.#deps.clearAll({ actor: ctx.actor, confirmedVia: confirmed.via });
    return cleared.ok ? { ok: true } : fail('root_tasks_running');
  }

  async #accept(ctx: AdminContext): Promise<AdminResult> {
    const drift = this.#deps.assembly.drift();
    if (drift === null) return fail('assembly.no_drift');
    const confirmed = await this.#ask('accept_assembly', ctx, 'high', '认可当前的装配清单', [...describeHeld(drift.held), NOT_YOU]);
    if (!confirmed.ok) return confirmed;
    const assembly = this.#deps.assembly.recorded();
    await this.#deps.journal.append([{
      type: 'plugin.assembly_accepted', provenance: 'observed', actor: KERNEL, scope: {}, ...corrOf(ctx),
      data: { stamp: assembly.stamp, assembly, accepted: drift.held, confirmedVia: confirmed.via },
    }]);
    this.#deps.assembly.release();
    return { ok: true };
  }

  async #replace(slot: SlotId, to: PluginId, ctx: AdminContext): Promise<AdminResult> {
    const { assembly } = this.#deps;
    const current = assembly.current(slot);
    // TODO(P1-13-10)：不受保护的位置在桌面窗口里确认、不经本通道（8.1），plugin.slot_replaced 的 confirmedVia 却必填；阶段 8 做插件页时定，现在回 unsupported。
    if (!current.protected) return fail('unsupported');
    if (!assembly.writable()) return fail('assembly.read_only');
    const next = assembly.candidate(slot, to);
    if (next === undefined) return fail('assembly.unknown_provider');
    const confirmed = await this.#ask('replace_slot', ctx, 'highest', `更换“${current.title}”的担任者：${current.ref.plugin} → ${next.plugin}`, [
      `这是受保护的位置，担任者能直接影响${current.title}。`, '更换在下次启动本机服务后生效，进行中的任务会被中断。', NOT_YOU,
    ]);
    if (!confirmed.ok) return confirmed;
    const stamp = assembly.replace(slot, to);
    await this.#deps.journal.append([{
      type: 'plugin.slot_replaced', provenance: 'observed', actor: KERNEL, scope: {}, ...corrOf(ctx),
      data: { ...stamp, slot, from: current.ref, to: next, protected: true, effective: 'next_start', confirmedVia: confirmed.via },
    }]);
    return { ok: true };
  }

  async #ask(
    purpose: AdminActionKind, ctx: AdminContext, level: ConfirmLevel, title: string, body: string[],
  ): Promise<{ ok: true; via: ConfirmedVia } | { ok: false; reason: AdminFailure }> {
    const via: ConfirmedVia = this.#deps.mode === 'desktop' ? 'shell_dialog' : 'terminal';
    const outcome = await this.#deps.confirm({ title, body, level });
    switch (outcome.kind) {
      case 'confirmed': return { ok: true, via };
      case 'busy': return { ok: false, reason: 'owner_confirm_busy' };
      case 'unavailable': return { ok: false, reason: 'owner_confirm_unavailable' };
      case 'declined':
      case 'expired': {
        await this.#deps.journal.append([{
          type: 'service.owner_confirm_declined', provenance: 'observed', actor: KERNEL, scope: {}, ...corrOf(ctx),
          data: { confirmId: outcome.confirmId, purpose, title, decision: outcome.kind, via, requestedBy: { kind: 'user' } },
        }]);
        return { ok: false, reason: outcome.kind === 'declined' ? 'owner_declined' : 'owner_confirm_expired' };
      }
    }
  }
}

function corrOf(ctx: AdminContext): { corr?: string } {
  return ctx.commandId === undefined ? {} : { corr: ctx.commandId };
}
