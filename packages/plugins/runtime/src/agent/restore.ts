// (d) Continue with the same assignment (04 Section 4.8; 04b Section 13: Retrieving process, summary and instructions from last official call list, following up on responses and tool results after that time.
import type { AssignmentJob, BlobStore, Journal, ModelMessage, ToolResultPart } from '@product/contracts';
import type { BlobRef, EventEnvelope, EventType, JsonValue, ToolCallId } from '@product/protocol';
import { array, blobRef, boolean, id, integer, json, literal, object, oneOf, optional, parseJson, string, union } from '@product/protocol';
import type { LoopCall } from '../loop-guard/index.js';
import { backfill, type CallEnd } from '../tools/backfill.js';
import { restartNotice } from './notices.js';

const WANT: readonly EventType[] = [
  'model.call_started', 'model.call_finished', 'model.call_failed', 'agent.context_compacted', 'tool.call_requested',
  'tool.call_finished', 'tool.call_failed', 'tool.call_rejected', 'tool.call_interrupted',
];
const NOT_RUN = new Set(['stop', 'takeover', 'urgent_instruction']);
const CLEANED = '（大块内容已按保存策略清理，这里用事件里的摘要代替）';
const textPart = object({ type: literal('text'), text: string() });
const imagePart = object({ type: literal('image'), image: blobRef }, { unknownKeys: 'ignore' });
const toolCallPart = object({ type: literal('tool_call'), toolCallId: id('tcl'), providerCallId: string(), name: string(), args: json() });
const toolResultPart = object({
  type: literal('tool_result'), toolCallId: id('tcl'), providerCallId: string(), content: array(union(textPart, imagePart)), isError: boolean(),
});
const reasoningPart = object({ type: literal('reasoning'), text: optional(string()), summary: optional(string()) }, { unknownKeys: 'ignore' });
const messageSchema = object({
  role: oneOf(['user', 'assistant', 'tool']), content: array(union(textPart, imagePart, toolCallPart, toolResultPart, reasoningPart)),
  label: optional(object({ kind: string(), ref: optional(string()) })),
});
const messagesSchema = array(messageSchema);
const manifestSchema = object({
  v: literal(1), step: integer({ min: 1 }), compactedThroughStep: optional(integer({ min: 1 })),
  segments: array(object({ kind: string(), blob: blobRef }, { unknownKeys: 'ignore' })),
}, { unknownKeys: 'ignore' });
const responseSchema = object({
  v: literal(1), message: messageSchema,
  toolCalls: array(object({ toolCallId: id('tcl'), providerCallId: string(), name: string() }, { unknownKeys: 'ignore' })),
}, { unknownKeys: 'ignore' });

type Piece =
  | { type: 'text'; text: string }
  | { type: 'image'; image: BlobRef }
  | { type: 'tool_call'; toolCallId: ToolCallId; providerCallId: string; name: string; args: JsonValue }
  | { type: 'tool_result'; toolCallId: ToolCallId; providerCallId: string; content: readonly ({ type: 'text'; text: string } | { type: 'image'; image: BlobRef })[]; isError: boolean }
  | { type: 'reasoning'; text?: string; summary?: string };
type SavedMessage = { role: 'user' | 'assistant' | 'tool'; content: readonly Piece[]; label?: { kind: string; ref?: string } };

export interface RestoredOk {
  ok: true;
  step: number;
  /** The serial number of the first official model assigned; the earlier instructions were still included in the previous one... when they were not called, they were infinity.*/
  firstSeq: number;
  history: ModelMessage[];
  summary: ModelMessage[];
  /** The last official call list.instructions No time is empty, the cycle is re-spelled by extrapolation.*/
  instructions: ModelMessage[];
  compactedThrough?: number;
  calls: LoopCall[];
  /** This service is only available once it is restarted; keep writing after pause.*/
  notice?: string;
}

export type Restored = RestoredOk | { ok: false; message: string };

type Store = Pick<Journal, 'read'> & { blobs: Pick<BlobStore, 'open'> };

const isStarted = (event: EventEnvelope): event is EventEnvelope<'model.call_started'> => event.type === 'model.call_started';
const isFinished = (event: EventEnvelope): event is EventEnvelope<'model.call_finished'> => event.type === 'model.call_finished';
const isFailed = (event: EventEnvelope): event is EventEnvelope<'model.call_failed'> => event.type === 'model.call_failed';
const isRequested = (event: EventEnvelope): event is EventEnvelope<'tool.call_requested'> => event.type === 'tool.call_requested';
type ToolEnd =
  | EventEnvelope<'tool.call_finished'>
  | EventEnvelope<'tool.call_failed'>
  | EventEnvelope<'tool.call_rejected'>
  | EventEnvelope<'tool.call_interrupted'>;
function isToolEnd(event: EventEnvelope): event is ToolEnd {
  return event.type === 'tool.call_finished' || event.type === 'tool.call_failed' || event.type === 'tool.call_rejected' || event.type === 'tool.call_interrupted';
}
function findFinished(events: readonly EventEnvelope[], callId: EventEnvelope<'model.call_finished'>['data']['callId']): EventEnvelope<'model.call_finished'> | undefined {
  for (const event of events) if (isFinished(event) && event.data.callId === callId) return event;
  return undefined;
}
function findFailed(events: readonly EventEnvelope[], callId: EventEnvelope<'model.call_failed'>['data']['callId']): EventEnvelope<'model.call_failed'> | undefined {
  for (const event of events) if (isFailed(event) && event.data.callId === callId) return event;
  return undefined;
}
function toolName(events: readonly EventEnvelope[], toolCallId: ToolCallId): string | undefined {
  for (const event of events) if (isRequested(event) && event.data.toolCallId === toolCallId) return event.data.tool;
  return undefined;
}

function findEnd(events: readonly EventEnvelope[], toolCallId: ToolCallId, last = false): ToolEnd | undefined {
  const list = last ? [...events].reverse() : events;
  for (const event of list) if (isToolEnd(event) && event.data.toolCallId === toolCallId) return event;
  return undefined;
}

async function readText(blobs: Pick<BlobStore, 'open'>, ref: BlobRef): Promise<string | { purged: true }> {
  const opened = await blobs.open(ref);
  if ('purged' in opened) return { purged: true };
  const chunks: Uint8Array[] = [];
  for await (const chunk of opened) chunks.push(chunk);
  let n = 0;
  for (const chunk of chunks) n += chunk.byteLength;
  const bytes = new Uint8Array(n);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function asMessages(saved: readonly SavedMessage[]): ModelMessage[] {
  return saved.map((message) => ({
    role: message.role,
    content: message.content.map((part) => {
      if (part.type === 'text') return { type: 'text' as const, text: part.text };
      if (part.type === 'image') return { type: 'image' as const, image: part.image };
      if (part.type === 'tool_call') return { type: 'tool_call' as const, toolCallId: part.toolCallId, providerCallId: part.providerCallId, name: part.name, args: part.args };
      if (part.type === 'tool_result') return { type: 'tool_result' as const, toolCallId: part.toolCallId, providerCallId: part.providerCallId, content: [...part.content], isError: part.isError };
      return { type: 'reasoning' as const, ...(part.text === undefined ? {} : { text: part.text }), ...(part.summary === undefined ? {} : { summary: part.summary }) };
    }),
    ...(message.label === undefined ? {} : { label: message.label }),
  }));
}

function cleanedText(summary: string): string {
  return summary === '' ? CLEANED : `${CLEANED}\n${summary}`;
}

function cleaned(summary: string): ModelMessage {
  return { role: 'user', content: [{ type: 'text', text: cleanedText(summary) }] };
}

function toolSummaries(events: readonly EventEnvelope[], match: (event: EventEnvelope<'tool.call_requested'>) => boolean): string {
  const lines: string[] = [];
  for (const event of events) {
    if (!isRequested(event) || !match(event) || event.data.summary === '') continue;
    lines.push(event.data.summary);
  }
  return lines.join('\n');
}

const isCompacted = (event: EventEnvelope): event is EventEnvelope<'agent.context_compacted'> => event.type === 'agent.context_compacted';

function latestCompacted(events: readonly EventEnvelope[]): number | undefined {
  let to: number | undefined;
  for (const event of events) if (isCompacted(event)) to = event.data.replacedSteps.to;
  return to;
}

/** The failure factor does not count (04 Section 3.2).interrupted It's a kind of failure, not cancellation.*/
function callCounted(events: readonly EventEnvelope[], callId: EventEnvelope<'model.call_started'>['data']['callId']): boolean {
  const finished = findFinished(events, callId);
  const failed = findFailed(events, callId);
  return finished !== undefined || (failed !== undefined && failed.data.kind !== 'cancelled');
}

async function loadMessages(blobs: Pick<BlobStore, 'open'>, ref: BlobRef, what: string, fallback: string): Promise<{ ok: true; messages: ModelMessage[]; purged?: true } | { ok: false; message: string }> {
  const text = await readText(blobs, ref);
  if (typeof text !== 'string') return { ok: true, purged: true, messages: [cleaned(fallback)] };
  const parsed = parseJson(text, messagesSchema);
  if (!parsed.ok) {
    const issue = parsed.issues[0];
    return { ok: false, message: issue === undefined ? what : `${what}（${issue.path} ${issue.message}）` };
  }
  return { ok: true, messages: asMessages(parsed.value) };
}

function shown(parts: readonly ToolResultPart[]): ({ type: 'text'; text: string } | { type: 'image'; image: BlobRef })[] {
  const content: ({ type: 'text'; text: string } | { type: 'image'; image: BlobRef })[] = [];
  for (const part of parts) {
    if (part.kind === 'image') content.push({ type: 'image', image: part.blob });
    else if (part.kind === 'text') content.push({ type: 'text', text: part.text });
    else content.push({ type: 'text', text: part.note });
  }
  return content;
}

async function endOf(blobs: Pick<BlobStore, 'open'>, event: ToolEnd, summary: string): Promise<CallEnd> {
  if (event.type === 'tool.call_finished') {
    const text = await readText(blobs, event.data.result);
    return { kind: 'done', ok: event.data.ok, content: [{ kind: 'text', text: typeof text === 'string' ? text : cleanedText(summary) }] };
  }
  if (event.type === 'tool.call_failed') {
    return {
      kind: 'failed', error: event.data.error,
      ...(event.data.cause === undefined ? {} : { cause: event.data.cause }),
      ...(event.data.outcome === undefined ? {} : { outcome: event.data.outcome }),
    };
  }
  if (event.type === 'tool.call_rejected') {
    return { kind: 'rejected', by: event.data.by, ...(event.data.handover === undefined ? {} : { handover: event.data.handover }) };
  }
  return { kind: 'failed', error: { kind: 'interrupted', message: '本机服务重启，结果未知' }, outcome: 'unknown' };
}

function errored(end: CallEnd | undefined): boolean {
  return end === undefined || end.kind !== 'done' || !end.ok;
}

function loopStatus(end: CallEnd): LoopCall['status'] {
  if (end.kind === 'rejected') return end.by === 'policy' || end.by === 'user' ? 'rejected' : 'not_run';
  if (end.kind === 'failed') return end.cause !== undefined && NOT_RUN.has(end.cause) ? 'not_run' : 'failed';
  if (end.kind === 'abandoned') return 'not_run';
  return end.ok ? 'ok' : 'failed';
}

export async function restoreContext(journal: Store, job: AssignmentJob): Promise<Restored> {
  const events: EventEnvelope[] = [];
  for await (const event of journal.read({ rootTaskId: job.rootTaskId, types: [...WANT] })) {
    if (event.scope.assignmentId === job.assignmentId) events.push(event);
  }
  const calls: LoopCall[] = [];
  for (const event of events) {
    if (!isRequested(event)) continue;
    const endEvent = findEnd(events, event.data.toolCallId);
    if (endEvent === undefined) continue;
    const end = await endOf(journal.blobs, endEvent, event.data.summary);
    const resultText = end.kind === 'failed' ? end.error.message : end.kind === 'done' ? end.content?.map((part) => (part.kind === 'text' ? part.text : '')).join('\n') : undefined;
    calls.push({
      toolCallId: event.data.toolCallId, tool: event.data.tool, argsHash: event.data.argsHash, status: loopStatus(end),
      ...(resultText === undefined || resultText === '' ? {} : { resultText }),
    });
  }
  const started = events.filter(isStarted).filter((event) => event.data.purpose === 'step' || event.data.purpose === 'plan');
  const last = started.at(-1);
  const firstSeq = started[0]?.seq ?? Number.POSITIVE_INFINITY;
  const unknown = events.flatMap((event) => {
    if (!isToolEnd(event)) return [];
    if (event.type === 'tool.call_interrupted') return [event.data.toolCallId];
    if (event.type === 'tool.call_failed' && event.data.outcome === 'unknown') return [event.data.toolCallId];
    return [];
  });
  const notice = job.resume?.after === 'interrupted' ? restartNotice(unknown.map((toolCallId) => {
    const name = toolName(events, toolCallId);
    return name === undefined ? toolCallId : `${name} ${toolCallId}`;
  })) : undefined;
  if (last === undefined) {
    return { ok: true, step: 0, firstSeq, history: [], summary: [], instructions: [], calls, ...(notice === undefined ? {} : { notice }) };
  }
  const finished = findFinished(events, last.data.callId);
  const tail = finished === undefined ? { ok: true as const, messages: [] as ModelMessage[] } : await tailMessages(journal.blobs, events, finished);
  if (!tail.ok) return tail;
  const earlier = toolSummaries(events, (event) => event.data.modelCallId !== last.data.callId);
  const noted = { ...(notice === undefined ? {} : { notice }) };
  const text = await readText(journal.blobs, last.data.input.manifest);
  if (typeof text !== 'string') {
    let step = 0;
    for (const event of started) if (callCounted(events, event.data.callId)) step += 1;
    const compacted = latestCompacted(events);
    return {
      ok: true, step, firstSeq, history: [cleaned(earlier), ...tail.messages], summary: [], instructions: [], calls,
      ...(compacted === undefined ? {} : { compactedThrough: compacted }), ...noted,
    };
  }
  const manifest = parseJson(text, manifestSchema);
  if (!manifest.ok) return { ok: false, message: '上次调用的上下文清单对不上，没法继续这个委派' };
  const segment = (kind: string): BlobRef | undefined => manifest.value.segments.find((item) => item.kind === kind)?.blob;
  const historyRef = segment('history');
  const summaryRef = segment('summary');
  const instructionsRef = segment('instructions');
  const history = historyRef === undefined ? { ok: true as const, messages: [] as ModelMessage[] } : await loadMessages(journal.blobs, historyRef, '上次调用的过程段读不出来', earlier);
  if (!history.ok) return history;
  const summary = summaryRef === undefined ? { ok: true as const, messages: [] as ModelMessage[] } : await loadMessages(journal.blobs, summaryRef, '上次调用的摘要段读不出来', earlier);
  if (!summary.ok) return summary;
  const instructions = instructionsRef === undefined ? { ok: true as const, messages: [] as ModelMessage[] } : await loadMessages(journal.blobs, instructionsRef, '上次调用的指示段读不出来', '');
  if (!instructions.ok) return instructions;
  const step = callCounted(events, last.data.callId) ? manifest.value.step : manifest.value.step - 1;
  return {
    ok: true, step, firstSeq, history: [...history.messages, ...tail.messages], summary: summary.messages,
    instructions: 'purged' in instructions ? [] : instructions.messages, calls,
    ...(manifest.value.compactedThroughStep === undefined ? {} : { compactedThrough: manifest.value.compactedThroughStep }), ...noted,
  };
}

type OriginalCall = { toolCallId: ToolCallId; providerCallId: string; name: string };

async function resultMessage(
  blobs: Pick<BlobStore, 'open'>, events: readonly EventEnvelope[], finished: EventEnvelope<'model.call_finished'>,
  requested: readonly EventEnvelope<'tool.call_requested'>[], originals: readonly OriginalCall[],
): Promise<ModelMessage | undefined> {
  if (originals.length === 0) return undefined;
  const items: { toolCallId: ToolCallId; providerCallId: string; name: string; providerId: string | undefined; end: CallEnd }[] = [];
  for (const call of originals) {
    let toolCallId: ToolCallId = call.toolCallId;
    for (const event of requested) if (event.data.retryOf === toolCallId) toolCallId = event.data.toolCallId;
    const endEvent = findEnd(events, toolCallId, true);
    const summary = requested.find((event) => event.data.toolCallId === toolCallId)?.data.summary ?? '';
    const end = endEvent === undefined ? undefined : await endOf(blobs, endEvent, summary);
    const asked = requested.find((event) => event.data.toolCallId === call.toolCallId);
    items.push({
      toolCallId: call.toolCallId, providerCallId: call.providerCallId, name: call.name,
      providerId: asked?.data.providerId, end: end ?? { kind: 'failed' as const, error: { kind: 'interrupted', message: '本机服务重启，结果未知' }, outcome: 'unknown' as const },
    });
  }
  const filled = backfill(items.map((item) => ({
    toolCallId: item.toolCallId, tool: item.name, ...(item.providerId === undefined ? {} : { providerId: item.providerId }), end: item.end,
  })));
  return {
    role: 'tool', label: { kind: 'tool_results', ref: finished.data.callId },
    content: originals.map((call, index) => ({
      type: 'tool_result' as const, toolCallId: call.toolCallId, providerCallId: call.providerCallId,
      content: shown(filled[index] ?? []), isError: errored(items[index]?.end),
    })),
  };
}

async function tailMessages(
  blobs: Pick<BlobStore, 'open'>, events: readonly EventEnvelope[], finished: EventEnvelope<'model.call_finished'>,
): Promise<{ ok: true; messages: ModelMessage[] } | { ok: false; message: string }> {
  const requested = events.filter(isRequested).filter((event) => event.data.modelCallId === finished.data.callId);
  const fromEvents = requested.filter((event) => event.data.retryOf === undefined).map((event) => ({
    toolCallId: event.data.toolCallId, providerCallId: event.data.toolCallId, name: event.data.tool,
  }));
  const text = await readText(blobs, finished.data.response);
  if (typeof text !== 'string') {
    const note = cleaned(toolSummaries(events, (event) => event.data.modelCallId === finished.data.callId));
    const results = await resultMessage(blobs, events, finished, requested, fromEvents);
    return { ok: true, messages: results === undefined ? [note] : [note, results] };
  }
  const parsed = parseJson(text, responseSchema);
  if (!parsed.ok) return { ok: false, message: '上次模型回复读不出来，没法继续这个委派' };
  const originals = parsed.value.toolCalls.length > 0 ? parsed.value.toolCalls : fromEvents;
  const results = await resultMessage(blobs, events, finished, requested, originals);
  const head = asMessages([parsed.value.message])[0];
  if (head === undefined) return { ok: false, message: '上次模型回复读不出来，没法继续这个委派' };
  return { ok: true, messages: results === undefined ? [head] : [head, results] };
}
