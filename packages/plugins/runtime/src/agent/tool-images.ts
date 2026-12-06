// Screenshots and fs_read The only three recent images left together are those of the 04 section 4.5. The attached pictures are not available.tool_result Three of them.
// Return to original arrays when no more than 3 sheets are in place.
import type { ModelMessage } from '@product/contracts';
import type { JsonValue } from '@product/protocol';

export const TOOL_IMAGE_CAP = 3;
export interface ImageRecord { seq: number; summary?: string }

const argPath = (args: JsonValue): string | undefined => (
  typeof args === 'object' && args !== null && !Array.isArray(args) && 'path' in args && typeof args.path === 'string' ? args.path : undefined
);

export function imageRecordFrom(view: unknown, toolCallId: string): ImageRecord | undefined {
  if (typeof view !== 'object' || view === null || !('toolCalls' in view)) return undefined;
  const call = (view as { toolCalls?: Record<string, { seq?: number; summary?: string; status?: { basis?: readonly number[] } }> }).toolCalls?.[toolCallId];
  if (call === undefined) return undefined;
  const basis = call.status?.basis;
  const seq = basis !== undefined && basis.length > 0 ? basis[basis.length - 1] : call.seq;
  if (typeof seq !== 'number') return undefined;
  return call.summary === undefined ? { seq } : { seq, summary: call.summary };
}

export function retainRecentToolImages(messages: readonly ModelMessage[], recordOf: (toolCallId: string) => ImageRecord | undefined): ModelMessage[] {
  const calls = new Map<string, { name: string; path?: string }>();
  const slots: { at: string; toolCallId: string }[] = [];
  messages.forEach((message, mi) => message.content.forEach((part, pi) => {
    if (part.type === 'tool_call') {
      const path = argPath(part.args);
      calls.set(part.toolCallId, path === undefined ? { name: part.name } : { name: part.name, path });
    }
    if (part.type !== 'tool_result') return;
    part.content.forEach((inner, ii) => { if (inner.type === 'image') slots.push({ at: `${mi}\0${pi}\0${ii}`, toolCallId: part.toolCallId }); });
  }));
  if (slots.length <= TOOL_IMAGE_CAP) return messages as ModelMessage[];
  const drop = new Set(slots.slice(0, slots.length - TOOL_IMAGE_CAP).map((slot) => slot.at));
  return messages.map((message, mi) => {
    let changed = false;
    const content = message.content.map((part, pi) => {
      if (part.type !== 'tool_result') return part;
      const next = part.content.map((inner, ii) => {
        if (inner.type !== 'image' || !drop.has(`${mi}\0${pi}\0${ii}`)) return inner;
        changed = true;
        const call = calls.get(part.toolCallId);
        const record = recordOf(part.toolCallId);
        const seq = record?.seq ?? 0;
        const text = call?.name === 'fs_read' ? `图片：${call.path ?? ''}，记录序号 ${seq}` : `截图：${record?.summary ?? call?.name ?? '截图'}，记录序号 ${seq}`;
        return { type: 'text' as const, text };
      });
      return changed ? { ...part, content: next } : part;
    });
    return changed ? { ...message, content } : message;
  });
}
