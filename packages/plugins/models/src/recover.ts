// Restart two rows of re-entry to the model (01 Section 9.1 step 4: call on when killed model.call_failed (interrupted)
// Scheduled, not yet started the re-test.model.retry_abandoned (service_restart. by the numbering of the article at which it begins; cause No, it's from the core.service.started.
// Based on startup ModelBook Read the record: The events are read together at the next start, and they are closed, so only a few reboots are made.
import type { EventDraft } from '@product/protocol';
import type { ModelBook } from './book.js';

const SYSTEM = { kind: 'system', module: 'models' } as const;
export const INTERRUPTED_MESSAGE = '本机服务重启时这次调用还没结束';

export function recoverDrafts(book: Pick<ModelBook, 'openCalls' | 'pendingRetries'>): EventDraft[] {
  const calls = [...book.openCalls.values()].map((call): [number, EventDraft] => [call.seq, {
    type: 'model.call_failed', provenance: 'observed', actor: SYSTEM, scope: call.scope, corr: call.callId,
    // The record does not show the response head to the point, but the output is open: no output button connect Remember.
    data: { callId: call.callId, stage: call.output ? 'stream' : 'connect', kind: 'interrupted', message: INTERRUPTED_MESSAGE, retryable: false, willRetry: false },
  }]);
  const retries = [...book.pendingRetries.values()].map((retry): [number, EventDraft] => [retry.seq, {
    type: 'model.retry_abandoned', provenance: 'observed', actor: SYSTEM, scope: retry.scope, corr: retry.callId,
    data: { callId: retry.callId, reason: 'service_restart' },
  }]);
  return [...calls, ...retries].sort(([a], [b]) => a - b).map(([, draft]) => draft);
}
