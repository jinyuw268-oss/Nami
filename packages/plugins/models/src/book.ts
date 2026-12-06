// Models access their own calculations (03 Section 8.3.8.7): Service provider configuration, recent connection tests, default model, set key.01 WorldState.providers,
// defaultModel The projector is not yet available (16.1 +).capabilities (), models () It's synchronized again, so this plugin is read from the execution record and updated with the subscription.
// And then you'll remember the call and the retry, and when it's restarted, recover Ending the event accordingly(01 I'm sorry 9.1 Section 4 Step).
import type { Journal } from '@product/contracts';
import type {
  ConnectionTestReport, CoreEventType, EventEnvelope, EventType, ModelCallId, ModelRef, ProviderConfiguredData, ProviderId, Scope, Seq, TaskId,
  UsageBudgetSetData,
} from '@product/protocol';

function is<T extends CoreEventType>(e: EventEnvelope, type: T): e is EventEnvelope<T & EventType> {
  return e.type === type;
}

/** seq It's the one that started.call_started or retry_scheduled)Serial number, scope Just do it.*/
export interface OpenCall { callId: ModelCallId; seq: Seq; scope: Scope; output: boolean }
export interface PendingRetry { callId: ModelCallId; seq: Seq; scope: Scope }

export class ModelBook {
  readonly providers = new Map<ProviderId, ProviderConfiguredData>();
  /** The key is...`${providerId}/${modelId}`. */
  readonly lastTests = new Map<string, ConnectionTestReport>();
  readonly secretSlots = new Set<string>();
  /** Current budget for the root mission (Section 12 of 03); cancelled (Section 12)cleared And then we delete it, and we cancel it in the currency, the alarm line, the exchange rate.*/
  readonly budgets = new Map<TaskId, UsageBudgetSetData>();
  defaultModel: ModelRef | null = null;
  /** call_started Not since.call_finished, call_failed It's...*/
  readonly openCalls = new Map<ModelCallId, OpenCall>();
  /** The key is...retry_scheduled Serial number: the next one.call_started Take it as cause (03 Section 6.3 ), writing at waiver retry_abandoned. */
  readonly pendingRetries = new Map<Seq, PendingRetry>();
  private seq: Seq = 0;

  /** Read, the event that was sent by subscription is followed by serial number, without repetition.*/
  observe(e: EventEnvelope): void {
    if (e.seq <= this.seq) return;
    this.seq = e.seq;
    this.apply(e);
  }

  /** You just put it in your own first, and you don't push the serial number: the subscription is then sent again in order, the results are the same, and it's not missing from anyone else who wrote it before.*/
  apply(e: EventEnvelope): void {
    if (is(e, 'provider.configured')) this.providers.set(e.data.providerId, e.data);
    else if (is(e, 'provider.removed')) {
      this.providers.delete(e.data.providerId);
      for (const key of [...this.lastTests.keys()]) if (key.startsWith(`${e.data.providerId}/`)) this.lastTests.delete(key);
    } else if (is(e, 'provider.connection_tested')) this.lastTests.set(`${e.data.providerId}/${e.data.modelId}`, e.data);
    else if (is(e, 'provider.default_model_set')) this.defaultModel = e.data.modelRef;
    else if (is(e, 'secret.set')) this.secretSlots.add(e.data.slot);
    else if (is(e, 'secret.removed')) this.secretSlots.delete(e.data.slot);
    else if (is(e, 'usage.budget_set')) {
      if (e.data.cleared) this.budgets.delete(e.data.rootTaskId);
      else this.budgets.set(e.data.rootTaskId, e.data);
    } else this.track(e);
  }

  private track(e: EventEnvelope): void {
    if (is(e, 'model.call_started')) {
      this.openCalls.set(e.data.callId, { callId: e.data.callId, seq: e.seq, scope: e.scope, output: false });
      if (e.data.attempt > 1 && e.cause !== undefined) this.pendingRetries.delete(e.cause);
    } else if (is(e, 'model.output_started')) {
      const open = this.openCalls.get(e.data.callId);
      if (open !== undefined) this.openCalls.set(open.callId, { ...open, output: true });
    } else if (is(e, 'model.call_finished') || is(e, 'model.call_failed')) this.openCalls.delete(e.data.callId);
    else if (is(e, 'model.retry_scheduled')) this.pendingRetries.set(e.seq, { callId: e.data.callId, seq: e.seq, scope: e.scope });
    else if (is(e, 'model.retry_abandoned')) {
      for (const [seq, retry] of this.pendingRetries) if (retry.callId === e.data.callId) this.pendingRetries.delete(seq);
    }
  }

  /** Read the events that are already in place, then subscribe; return to unsure.*/
  static async load(journal: Pick<Journal, 'read' | 'subscribe'>): Promise<{ book: ModelBook; stop: () => void }> {
    const book = new ModelBook();
    for await (const e of journal.read({ afterSeq: 0 })) book.observe(e);
    const stop = journal.subscribe(book.seq, (e) => book.observe(e));
    return { book, stop };
  }

  lastTest(providerId: ProviderId, modelId: string): ConnectionTestReport | undefined {
    const report = this.lastTests.get(`${providerId}/${modelId}`);
    const cfg = this.providers.get(providerId);
    return report !== undefined && cfg !== undefined && report.configHash === cfg.configHash ? report : undefined;
  }
}
