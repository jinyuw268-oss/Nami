// Step 8 of the pipe "Refill" (04 Section 5.4): each call in the same batch gives the model a result in the order in which it is made; the tool results always contain external content marks, and the following is the same:
// Text is intercepted by Section 4.4 of 04 (whole instalment)KB); rejected, not executed in fixed terms.
import type { ToolOutcome, ToolResultPart } from '@product/contracts';
import type { Seq, ToolCallRejectedData } from '@product/protocol';
import { fitBatch } from '../results/index.js';

/**
 * note: the line that preceded the result (04 Section 5.6 merged); sandboxDenied: Records stopped by system sandbox at the time of execution.
 * abandoned: This service is waiting for approval or is not scheduled to start after it, without writing anything, and the next start is to be restored by: interrupted.
*/
export type CallEnd = (
  | { kind: 'done'; ok: boolean; content: ToolResultPart[]; error?: { kind: string; message: string }; yield?: ToolOutcome['yield'] }
  | { kind: 'failed'; error: { kind: string; message: string }; content?: ToolResultPart[]; cause?: string; outcome?: 'not_done' | 'partial' | 'unknown' }
  | { kind: 'rejected'; by: ToolCallRejectedData['by']; handover?: 'user_done' | 'user_declined'; agentText?: string }
  | { kind: 'abandoned' }
) & { note?: string; sandboxDenied?: Seq[] };

export interface BackfillItem { toolCallId: string; tool: string; providerId?: string; end: CallEnd }

/** 04 Fixed wording of section 5.4 (see models, user writing "user"); stop No, the provisional "stopped, not executed."policy Note from 05 (%2)PolicyVerdict.agentText). */
export function rejectionText(end: Extract<CallEnd, { kind: 'rejected' }>): string {
  switch (end.by) {
    case 'policy': return end.agentText ?? '被拒绝';
    case 'user': return '用户拒绝了';
    case 'skipped': return '没有执行：前一个调用没有成功';
    case 'paused': return '因暂停未执行';
    case 'takeover': return '用户接管期间未执行';
    case 'stop': return '已停止，未执行';
    case 'interrupted': return '本机服务重启，未执行';
    case 'handover': return `已交给用户本人完成：${end.handover === 'user_done' ? '用户已完成' : '用户没有完成'}`;
    default: return end.agentText ?? '没有执行';
  }
}

/** Text of the full result: Store tool.call_finished.result Here.read_result Read it, and it's the source of the results.*/
export function resultText(content: readonly ToolResultPart[]): string {
  return content.map((p) => (p.kind === 'text' ? p.text : p.kind === 'ref' ? `${p.note}（大块内容 ${p.blob.hash}）` : `（图片 ${p.blob.hash}）`)).join('\n');
}

const open = (item: BackfillItem): string => `【工具结果开始：${item.tool}${item.providerId === undefined ? '' : `，来自 ${item.providerId}`}】`;
const CLOSE = '【工具结果结束】';

export function backfill(items: readonly BackfillItem[]): ToolResultPart[][] {
  const texts = items.map((item) => {
    const end = item.end;
    if (end.kind === 'rejected' || end.kind === 'abandoned') return { toolCallId: item.toolCallId, text: '' };
    const body = resultText((end.content ?? []).filter((p) => p.kind !== 'image'));
    return { toolCallId: item.toolCallId, text: body };
  });
  const fitted = fitBatch(texts);
  return items.map((item, i) => {
    const end = item.end;
    const note = end.note === undefined ? '' : `${end.note}\n`;
    if (end.kind === 'rejected') return [{ kind: 'text', text: `${note}${rejectionText(end)}` }];
    if (end.kind === 'abandoned') return [{ kind: 'text', text: `${note}${rejectionText({ kind: 'rejected', by: 'interrupted' })}` }];
    const images = (end.content ?? []).filter((p) => p.kind === 'image');
    const error = end.kind === 'failed' ? end.error : end.error;
    const head = `${note}${error === undefined ? '' : `出错（${error.kind}）：${error.message}\n`}`;
    const body = fitted[i] ?? '';
    if (end.kind === 'failed' && body === '') return [{ kind: 'text', text: head.trimEnd() }];
    return [{ kind: 'text', text: `${head}${open(item)}\n${body}\n${CLOSE}` }, ...images];
  });
}
