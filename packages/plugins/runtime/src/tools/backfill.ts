// 管线第 8 步“回填”（04 第 5.4 节）：同一批每个调用都给模型一个结果，按原顺序；工具结果一律包外部内容标记，
// 文本按 04 第 4.4 节截取（整批 32 KB）；被拒绝、没执行的用固定措辞。
import type { ToolOutcome, ToolResultPart } from '@product/contracts';
import type { Seq, ToolCallRejectedData } from '@product/protocol';
import { fitBatch } from '../results/index.js';

/**
 * note：写在结果最前面的一行（04 第 5.6 节合并的结果）；sandboxDenied：执行时被系统沙箱拦下的记录。
 * abandoned：本机服务要停时在等批准、或排在它后面还没开始的调用，什么都没写，下次启动由恢复补成 by: interrupted。
*/
export type CallEnd = (
  | { kind: 'done'; ok: boolean; content: ToolResultPart[]; error?: { kind: string; message: string }; yield?: ToolOutcome['yield'] }
  | { kind: 'failed'; error: { kind: string; message: string }; content?: ToolResultPart[]; cause?: string; outcome?: 'not_done' | 'partial' | 'unknown' }
  | { kind: 'rejected'; by: ToolCallRejectedData['by']; handover?: 'user_done' | 'user_declined'; agentText?: string }
  | { kind: 'abandoned' }
) & { note?: string; sandboxDenied?: Seq[] };

export interface BackfillItem { toolCallId: string; tool: string; providerId?: string; end: CallEnd }

/** 04 第 5.4 节的固定措辞（给模型看，用户写“用户”）；stop 没列，暂定“已停止，未执行”。policy 的说明由 05 给（PolicyVerdict.agentText）。 */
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

/** 完整结果的文字：存进 tool.call_finished.result、给 read_result 读，也是打转的结果指纹的来源。 */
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
