// 重启恢复里归模型接入的两行（01 第 9.1 节第 4 步）：被杀时开着的调用补 model.call_failed（interrupted）
// 已排定、还没开始的重试补 model.retry_abandoned（service_restart）。按开始那一条的序号排；cause 不写，由内核指向 service.started。
// 依据是启动时 ModelBook 读到的记录：补写的事件下次启动时一并读进来、把它们收了尾，所以重启几次都只补一遍。
import type { EventDraft } from '@product/protocol';
import type { ModelBook } from './book.js';

const SYSTEM = { kind: 'system', module: 'models' } as const;
export const INTERRUPTED_MESSAGE = '本机服务重启时这次调用还没结束';

export function recoverDrafts(book: Pick<ModelBook, 'openCalls' | 'pendingRetries'>): EventDraft[] {
  const calls = [...book.openCalls.values()].map((call): [number, EventDraft] => [call.seq, {
    type: 'model.call_failed', provenance: 'observed', actor: SYSTEM, scope: call.scope, corr: call.callId,
    // 记录里看不出响应头到没到，只看得出输出开没开始：没有输出的按 connect 记。
    data: { callId: call.callId, stage: call.output ? 'stream' : 'connect', kind: 'interrupted', message: INTERRUPTED_MESSAGE, retryable: false, willRetry: false },
  }]);
  const retries = [...book.pendingRetries.values()].map((retry): [number, EventDraft] => [retry.seq, {
    type: 'model.retry_abandoned', provenance: 'observed', actor: SYSTEM, scope: retry.scope, corr: retry.callId,
    data: { callId: retry.callId, reason: 'service_restart' },
  }]);
  return [...calls, ...retries].sort(([a], [b]) => a - b).map(([, draft]) => draft);
}
