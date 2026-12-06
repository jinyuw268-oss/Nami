// B4 Line (Line)I-17, I-18, I-20, I-22 Test: a good record of the model and the large piece of content it quotes.
// Data of events protocol Lee.model.*, intervention.*, message.*, assignment.reported Formatting (defunct)I-02 Check it out. See the tests;
// Big pieces, real.sha256, in the data directory or export directory blobs/sha256/ab/cd/The way it looks.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { json, parseJson, type BlobRef, type EventEnvelope, type EventType, type Id, type IdPrefix, type ModelCallId } from '@product/protocol';
import { draft, reseal } from './support.js';

export function ident<P extends IdPrefix>(prefix: P, n: number): Id<P> {
  return `${prefix}_${String(n).padStart(26, '0')}`;
}

export const TASK = ident('tsk', 1);
export const AGENT = ident('agt', 1);
export const ASSIGNMENT = ident('asg', 1);
export const callIdOf = (n: number): ModelCallId => ident('mdl', n);

const MODELS = { plugin: 'builtin.models', version: '0.1.0' } as const;
const SYSTEM = { kind: 'system', module: 'models' } as const;
const SCOPE = { rootTaskId: TASK, taskId: TASK, agentId: AGENT, assignmentId: ASSIGNMENT } as const;

export interface TestBlob { ref: BlobRef; bytes: Buffer }

export function blobOf(text: string, mime = 'text/plain'): TestBlob {
  const bytes = Buffer.from(text, 'utf8');
  return { ref: { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, mime }, bytes };
}

/** Write large pieces to < Directory > /blobs/sha256/ab/cd/< Summary > (data catalogue and export catalogue in the same way).*/
export function writeBlobs(dir: string, blobs: Iterable<TestBlob>): void {
  for (const { ref, bytes } of blobs) {
    const file = path.join(dir, 'blobs', 'sha256', ref.hash.slice(0, 2), ref.hash.slice(2, 4), ref.hash);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
}

export type Channel = 'text' | 'reasoning' | 'tool_args';
export interface DeltaSpec { channel: Channel; part: number; text: string }

export interface Includes { instructions: number[]; messages: string[]; reports: string[]; notices: string[] }
export const NO_INCLUDES: Includes = { instructions: [], messages: [], reports: [], notices: [] };

/** Draft of an event: seq By sequence () Ordered, cause Default refers to the first one.*/
export interface Item { type: EventType; data: unknown; blobs?: BlobRef[]; actor?: EventEnvelope['actor']; scope?: EventEnvelope['scope']; plugin?: EventEnvelope['source']['plugin']; corr?: string; cause?: number | null }

export function sequence(items: readonly Item[]): EventEnvelope[] {
  return reseal(items.map((item, i) => {
    const seq = i + 1;
    const cause = item.cause === undefined ? (seq > 1 ? seq - 1 : undefined) : item.cause === null ? undefined : item.cause;
    return draft(seq, {
      type: item.type, data: item.data, source: item.plugin === undefined ? MODELS : { plugin: item.plugin, version: '0.1.0' },
      actor: item.actor ?? SYSTEM, scope: item.scope ?? SCOPE,
      ...(item.blobs === undefined ? {} : { blobs: item.blobs }), ...(item.corr === undefined ? {} : { corr: item.corr }),
      ...(cause === undefined ? {} : { cause }),
    });
  }));
}

/** Requests sent each time they are called (in thousands of United States dollars)WireManifest: Two calls to share the same one, so that the bulk of the material can be weighed (the same summary is quoted in multiple events) and measurable.*/
export const WIRE = blobOf('{"wire":1}', 'application/json');

export function callStarted(n: number, includes: Partial<Includes> = {}, manifest: TestBlob = blobOf('{}', 'application/json'), wire: TestBlob = WIRE): Item {
  return {
    type: 'model.call_started', corr: callIdOf(n), blobs: [manifest.ref, wire.ref],
    data: {
      callId: callIdOf(n), modelRef: { providerId: 'p-test', modelId: 'm-test' }, wireFormat: 'test.scripted', purpose: 'step',
      input: { manifest: manifest.ref, wire: wire.ref, includes: { ...NO_INCLUDES, ...includes }, estInputTokens: 10 },
      redactions: 0, attempt: 1,
      params: { maxOutputTokens: 1000, tools: 0, images: 0, dropped: [], unverified: [] },
      timeouts: { connectMs: 1000, noResponseMs: 1000, firstOutputMs: 1000, totalMs: 10000 }, endpointHost: 'api.test.invalid',
    },
  };
}

export function deltaItems(n: number, deltas: readonly DeltaSpec[]): Item[] {
  const received = new Map<number, number>();
  return deltas.map((delta, i) => {
    const offset = received.get(delta.part) ?? 0;
    received.set(delta.part, offset + delta.text.length);
    return {
      type: 'model.output_delta', corr: callIdOf(n),
      data: { callId: callIdOf(n), channel: delta.channel, part: delta.part, offset, text: { modelText: delta.text }, firstAt: 1000 + i, lastAt: 1000 + i },
    };
  });
}

/** Full reply content: one for each component, by the number of the component (in the row)models/parts.ts It's...build). */
export function responseOf(deltas: readonly DeltaSpec[]): TestBlob {
  const parts = new Map<number, { channel: Channel; text: string }>();
  for (const delta of deltas) {
    const part = parts.get(delta.part) ?? { channel: delta.channel, text: '' };
    part.text += delta.text;
    parts.set(delta.part, part);
  }
  const content = [...parts].sort(([a], [b]) => a - b).map(([, part]) => {
    if (part.channel === 'text') return { type: 'text', text: part.text };
    if (part.channel === 'reasoning') return { type: 'reasoning', text: part.text };
    return { type: 'tool_call', toolCallId: ident('tcl', 1), providerCallId: 'call-1', name: 'echo', args: toolArgs(part.text) };
  });
  return blobOf(JSON.stringify({ v: 1, message: { role: 'assistant', content }, toolCalls: [], stopReason: 'end', providerStopReason: 'stop' }), 'application/json');
}

function toolArgs(text: string): unknown {
  const parsed = parseJson(text, json());
  if (!parsed.ok) throw new Error('夹具里的工具参数片段拼起来不是 JSON');
  return parsed.value;
}

export function callFinished(n: number, response: TestBlob, deltas: readonly DeltaSpec[]): Item {
  return {
    type: 'model.call_finished', corr: callIdOf(n), blobs: [response.ref],
    data: {
      callId: callIdOf(n), stopReason: 'end', providerStopReason: 'stop',
      usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'reported' },
      response: response.ref, textLength: deltas.filter((d) => d.channel === 'text').reduce((sum, d) => sum + d.text.length, 0), toolCalls: [],
    },
  };
}

/** One full call: call_started# The pieces, call_finished (Reciprocal)models/call.ts The ones that succeeded in writing.response It's the same as the footage.*/
export function wholeCall(n: number, deltas: readonly DeltaSpec[], opts: { includes?: Partial<Includes>; response?: readonly DeltaSpec[] } = {}): { items: Item[]; blobs: TestBlob[] } {
  const manifest = blobOf(JSON.stringify({ v: 1, call: n }), 'application/json');
  const response = responseOf(opts.response ?? deltas);
  return {
    items: [callStarted(n, opts.includes ?? {}, manifest), ...deltaItems(n, deltas), callFinished(n, response, deltas)],
    blobs: [manifest, WIRE, response],
  };
}

/** Two calls: first with text, reasoning, three components of the tool parameter, two segments per component, arrived staggered; second with only one text.*/
export const FIRST_CALL: readonly DeltaSpec[] = [
  { channel: 'text', part: 0, text: 'Hello, ' },
  { channel: 'reasoning', part: 1, text: 'think' },
  { channel: 'text', part: 0, text: 'world' },
  { channel: 'reasoning', part: 1, text: 'ing' },
  { channel: 'tool_args', part: 2, text: '{"a":' },
  { channel: 'tool_args', part: 2, text: '1}' },
];
export const SECOND_CALL: readonly DeltaSpec[] = [{ channel: 'text', part: 0, text: 'Done.' }];

export function twoCalls(): { events: EventEnvelope[]; blobs: TestBlob[] } {
  const first = wholeCall(1, FIRST_CALL);
  const second = wholeCall(2, SECOND_CALL);
  return { events: sequence([...first.items, ...second.items]), blobs: [...first.blobs, ...second.blobs] };
}
