// 模型接入自己的推算（03 第 8.3、8.7 节）：服务商配置、最近的连接测试、默认模型、已设置的密钥位。01 的 WorldState.providers、
// defaultModel 还没有推算器（16.1 节要加），capabilities()、models() 又是同步的，所以本插件从执行记录读一遍、再跟着订阅更新。
// 另记开着的调用和排着的重试，重启时 recover 据此补结束事件（01 第 9.1 节第 4 步）。
import type { Journal } from '@product/contracts';
import type {
  ConnectionTestReport, CoreEventType, EventEnvelope, EventType, ModelCallId, ModelRef, ProviderConfiguredData, ProviderId, Scope, Seq, TaskId,
  UsageBudgetSetData,
} from '@product/protocol';

function is<T extends CoreEventType>(e: EventEnvelope, type: T): e is EventEnvelope<T & EventType> {
  return e.type === type;
}

/** seq 是开始那一条（call_started 或 retry_scheduled）的序号，scope 照它记。 */
export interface OpenCall { callId: ModelCallId; seq: Seq; scope: Scope; output: boolean }
export interface PendingRetry { callId: ModelCallId; seq: Seq; scope: Scope }

export class ModelBook {
  readonly providers = new Map<ProviderId, ProviderConfiguredData>();
  /** 键是 `${providerId}/${modelId}`。 */
  readonly lastTests = new Map<string, ConnectionTestReport>();
  readonly secretSlots = new Set<string>();
  /** 根任务现行的预算（03 第 12 节）；取消（cleared）就删掉，取消时沿用它的币种、提醒线、汇率。 */
  readonly budgets = new Map<TaskId, UsageBudgetSetData>();
  defaultModel: ModelRef | null = null;
  /** call_started 之后还没有 call_finished、call_failed 的。 */
  readonly openCalls = new Map<ModelCallId, OpenCall>();
  /** 键是 retry_scheduled 的序号：下一次尝试的 call_started 以它为 cause（03 第 6.3 节），放弃时写 retry_abandoned。 */
  readonly pendingRetries = new Map<Seq, PendingRetry>();
  private seq: Seq = 0;

  /** 读到、订阅送来的事件按序号走一遍，不重复。 */
  observe(e: EventEnvelope): void {
    if (e.seq <= this.seq) return;
    this.seq = e.seq;
    this.apply(e);
  }

  /** 自己刚写的先应用，不推进序号：订阅随后按顺序再送一遍，结果相同，也不会漏掉在它之前别人写的。 */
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

  /** 读完已有的事件，再订阅之后的；返回退订。 */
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
