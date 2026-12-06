// read_result Tools (04 Section 4.4, 6.2): by res:<toolCallId> Retrieving full result, press msg:<messageId> Retrieving the full text of the message that was intercepted, in bits.
// Category internal (05 Section 3 "Reads of reading". Only the results of this assignment can be read, and the information sent to this assignment: all else, as not already done, is the same.result_not_found It doesn't say which one.
import type { Tool, ToolExecContext, ToolOutcome } from '@product/contracts';
import type { AssignmentId, BlobRef, MessageId, ToolCallId } from '@product/protocol';
import { isMessageRef, parseMessageRef, parseResultRef, READ_RESULT_MAX, sliceResult } from './slice.js';

export interface ReadResultArgs { ref: ToolCallId | MessageId; offset?: number; length?: number }

export interface ReadResultDeps {
  /** Press tool.call_finished.result Find the full results of this call and the assignment to which it belongs; rejected, failed, incomplete results not yet completed, return null. */
  resultOf(toolCallId: ToolCallId): Promise<{ assignmentId: AssignmentId; result: BlobRef } | null>;
  /** The full text of the message that was intercepted and the assignment it sent to the message.delivered The model called; it didn't arrive, it didn't stop, it didn't save the full text.null When I'm not.msg: No one can read it.*/
  messageOf?(messageId: MessageId): Promise<{ assignmentId: AssignmentId; full: BlobRef } | null>;
}

const NOT_NEGATIVE = (v: unknown): boolean => v === undefined || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);
const POSITIVE = (v: unknown): boolean => v === undefined || (typeof v === 'number' && Number.isSafeInteger(v) && v > 0);

function fail(kind: string, message: string): ToolOutcome {
  return { ok: false, content: [{ kind: 'text', text: message }], effectsComplete: true, error: { kind, message } };
}

function summarize(args: ReadResultArgs): string {
  const from = args.offset === undefined ? '' : `，从第 ${args.offset} 字节起`;
  return isMessageRef(args.ref) ? `读取完整内容：msg:${args.ref}${from}` : `读取完整结果：res:${args.ref}${from}`;
}

async function readAll(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of stream) {
    parts.push(part);
    size += part.length;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function readResultTool(deps: ReadResultDeps): Tool<ReadResultArgs> {
  return {
    name: 'read_result',
    title: '读取完整结果',
    description: `分段读取被截断的工具结果或消息。ref 写结果里给出的 res:<标识>，或消息里给出的 msg:<标识>；offset、length 按字节，每次最多 ${READ_RESULT_MAX} 字节。`,
    inputSchema: {
      type: 'object',
      properties: {
        ref: { type: 'string' },
        offset: { type: 'integer', minimum: 0 },
        length: { type: 'integer', minimum: 1, maximum: READ_RESULT_MAX },
      },
      required: ['ref'],
      additionalProperties: false,
    },
    category: 'internal',
    readOnly: true,
    interrupt: 'finish',
    timeoutMs: 10_000,
    validate(args) {
      if (typeof args !== 'object' || args === null) return { error: '参数要是对象' };
      const { ref, offset, length } = args as Record<string, unknown>;
      const parsed = typeof ref === 'string' ? parseResultRef(ref) ?? parseMessageRef(ref) : null;
      if (parsed === null) return { error: 'ref 要写成结果里给出的 res:<标识>，或消息里给出的 msg:<标识>' };
      if (!NOT_NEGATIVE(offset)) return { error: 'offset 要是不小于 0 的整数' };
      if (!POSITIVE(length)) return { error: 'length 要是大于 0 的整数' };
      return { ref: parsed, ...(typeof offset === 'number' ? { offset } : {}), ...(typeof length === 'number' ? { length } : {}) };
    },
    facts(args) {
      return { tool: 'read_result', category: 'internal', readOnly: true, summary: summarize(args) };
    },
    summarize,
    async execute(args, ctx) {
      if (isMessageRef(args.ref)) return readMessage(deps, args, args.ref, ctx);
      const found = await deps.resultOf(args.ref);
      if (found === null || found.assignmentId !== ctx.assignmentId) return fail('result_not_found', `找不到 res:${args.ref} 的结果`);
      const opened = await ctx.blobs.open(found.result);
      if ('purged' in opened) return fail('result_purged', `res:${args.ref} 的完整结果已按保存策略清理`);
      const slice = sliceResult(await readAll(opened), args);
      const state = slice.done ? '已读完' : `未读完，接着读 offset=${slice.end}`;
      const text = `res:${args.ref} 第 ${slice.start} 至 ${slice.end} 字节，共 ${slice.total} 字节（${state}）\n${slice.text}`;
      return { ok: true, content: [{ kind: 'text', text }], effectsComplete: true };
    },
  };
}

async function readMessage(deps: ReadResultDeps, args: ReadResultArgs, messageId: MessageId, ctx: ToolExecContext): Promise<ToolOutcome> {
  const found = (await deps.messageOf?.(messageId)) ?? null;
  if (found === null || found.assignmentId !== ctx.assignmentId) return fail('result_not_found', `找不到 msg:${messageId} 的内容`);
  const opened = await ctx.blobs.open(found.full);
  if ('purged' in opened) return fail('result_purged', `msg:${messageId} 的完整内容已按保存策略清理`);
  const slice = sliceResult(await readAll(opened), args);
  const state = slice.done ? '已读完' : `未读完，接着读 offset=${slice.end}`;
  return { ok: true, content: [{ kind: 'text', text: `msg:${messageId} 第 ${slice.start} 至 ${slice.end} 字节，共 ${slice.total} 字节（${state}）\n${slice.text}` }], effectsComplete: true };
}
