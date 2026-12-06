// Three types of route for management operations using the self-identified channel (02 Section 8.1, 8.2; PluginAdmin It's done by the kernel: change of the protected position, approval of the drift list, clean up the history.
// dialogue box title and body are generated here, with "Close without start" at the end; denied, expired service.owner_confirm_declined
// The connection number is for this order.commandId; not delivered to you (busy, unavailable Do not write the event, go back to the interface 409.
import type { Journal, JournalCore } from '@product/contracts';
import type {
  ActorRef, AdminActionKind, AssemblyDifference, AssemblyStamp, ConfirmLevel, ConfirmedVia, PluginAssemblyDriftData, PluginId, PluginRef,
  RecordedAssembly, RunMode, SlotId, TrustLevel,
} from '@product/protocol';
import type { ConfirmOutcome, OwnerConfirmAsk } from './channel/index.js';

/** The reason for failure is the 08 back code (409); unsupported It's a management operation that didn't happen.*/
export type AdminFailure =
  | 'owner_declined' | 'owner_confirm_expired' | 'owner_confirm_busy' | 'owner_confirm_unavailable' | 'root_tasks_running'
  | 'insufficient_scope' | 'assembly.no_drift' | 'assembly.read_only' | 'assembly.unknown_provider' | 'unsupported';
export type AdminResult = { ok: true } | { ok: false; reason: AdminFailure };

export interface AdminContext { actor: ActorRef; commandId?: string }

/** The kernel's hand assembly, the management operation is read and modified.*/
export interface AdminAssembly {
  drift(): PluginAssemblyDriftData | null;
  /** Press on confirmation RecordedAssembly The shape is taken from the assembly list (Section 7.4 of 02).*/
  recorded(): RecordedAssembly;
  /** plugin.assembly_accepted After the drop: Release the hold, component report no longer drift.*/
  release(): void;
  /** The current incumbent, the replacement; the replacement is not on the production list, or does not state that the position is undefined. */
  current(slot: SlotId): { ref: PluginRef & { trust: TrustLevel }; protected: boolean; title: string };
  candidate(slot: SlotId, to: PluginId): (PluginRef & { trust: TrustLevel }) | undefined;
  /** The assembly list is--assembly For (read-only)false. */
  writable(): boolean;
  /** Write back the assembly list (modified plus I) and return the new stamp; next launch effective.*/
  replace(slot: SlotId, to: PluginId): AssemblyStamp;
}

export interface AdminDeps {
  readonly mode: RunMode;
  confirm(ask: OwnerConfirmAsk): Promise<ConfirmOutcome>;
  /** kernel strapped.builtin.kernel The writing mouth.*/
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

  /** ctx: Who did it? This is the machine's interface.commandId (PluginAdmin.execute- The third parameter.*/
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
    // TODO (P1-13-10: Unprotected position confirmed in desktop window without this channel (8.1)plugin.slot_replaced It's...confirmedVia but must be filled; Stage 8 is set for plugin pages, now go back unsupported.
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
