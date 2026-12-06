// Three of the minimum connection tests (03 Section 10.1): flow text, tool call and fill in the results, see. Each is a normal model call (purpose=test) without retrying;
// Here's a group request.ModelService I'm going to be fine.call Send.
import { crc32, deflateSync } from 'node:zlib';
import type { ConnectionTestCancelled, ModelCallOutcome, ModelRequest } from '@product/contracts';
import type { ActorRef, BlobRef, ConnectionTestReport, ModelRef, Usage } from '@product/protocol';

type Item = ConnectionTestReport['results']['stream'];
export type TestCall = (req: ModelRequest) => Promise<ModelCallOutcome>;
export interface TestDeps {
  call: TestCall;
  put: (bytes: Uint8Array, mime: string) => Promise<BlobRef>;
  redact: (text: string) => string;
  /** No further items will be issued after the suspension; call I hang myself on it.*/
  signal?: AbortSignal;
}

const CANCELLED: ConnectionTestCancelled = { cancelled: true };

const OBSERVED_CHARS = 200;
const MESSAGE_CHARS = 200;
const TOOL = {
  name: 'record_color', description: '记下一种颜色',
  inputSchema: { type: 'object', properties: { color: { type: 'string', description: '颜色的英文名' } }, required: ['color'], additionalProperties: false },
};
const IMAGE_EDGE = 64;
const CIRCLE_RADIUS = 24;

/** Test diagram attached to product (03 Section 10.1): a red circle on white base, 64 x 64 PNG It's a live creation, the same bytes.*/
export function testImagePng(): Uint8Array {
  const row = IMAGE_EDGE * 3 + 1;
  const raw = Buffer.alloc(row * IMAGE_EDGE, 255);
  const c = (IMAGE_EDGE - 1) / 2;
  for (let y = 0; y < IMAGE_EDGE; y += 1) {
    raw[y * row] = 0;
    for (let x = 0; x < IMAGE_EDGE; x += 1) {
      if ((x - c) ** 2 + (y - c) ** 2 <= CIRCLE_RADIUS ** 2) raw.fill(0, y * row + 1 + x * 3 + 1, y * row + 1 + x * 3 + 3);
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(IMAGE_EDGE, 0);
  header.writeUInt32BE(IMAGE_EDGE, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function textOf(outcome: Extract<ModelCallOutcome, { ok: true }>): string {
  return outcome.response.message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
}

function observed(deps: TestDeps, text: string): Pick<Item, 'observed'> {
  const clean = deps.redact(text);
  return { observed: { modelText: clean.slice(0, OBSERVED_CHARS), ...(clean.length > OBSERVED_CHARS ? { truncated: true } : {}) } };
}

/** error One: the service provider answers and then takes the original words, replaces the saved key with 200 words.*/
function failed(deps: TestDeps, o: Extract<ModelCallOutcome, { ok: false }>, before: Item['callIds'] = []): Item {
  const said = o.failure.providerMessage;
  return { outcome: 'error', callIds: [...before, o.failure.callId], failure: o.failure.kind, ...(said === undefined ? {} : { message: deps.redact(said).slice(0, MESSAGE_CHARS) }) };
}

type Body = Omit<ModelRequest, 'model' | 'meta'>;

/** The tool calls for a thought-opening exercise, and the output ceiling leaves a margin for reflection (tentative).*/
export const TOOLS_MAX_OUTPUT = 4_096;

/**
 * Three requests for first call each; the second step of the tool adds the response and results of the tool in one of its models. Each time, the output is limited, the real interface test is the worst cost it can estimate.
 * The tool calls for a normal thought setting for the model, and the second step tests the retransmission of the reasoning; DeepSeek When I was thinking.tool_choice It's just...auto And then, by hint, the model calls.
*/
export function connectionTestRequests(image: BlobRef): { stream: Body; tools: Body; images: Body } {
  return {
    stream: { messages: [{ role: 'user', content: [{ type: 'text', text: '请只回答 OK' }] }], maxOutputTokens: 256, reasoning: { off: true } },
    tools: {
      messages: [{ role: 'user', content: [{ type: 'text', text: '请用参数 blue 调用 record_color 工具。收到结果后，用一句话确认已经记下。' }] }],
      tools: [TOOL], toolChoice: 'auto', maxOutputTokens: TOOLS_MAX_OUTPUT,
    },
    images: {
      messages: [{ role: 'user', content: [{ type: 'image', image }, { type: 'text', text: '图形是什么颜色，用一个英文单词回答' }] }], maxOutputTokens: 256, reasoning: { off: true },
    },
  };
}

export interface TestRun { results: ConnectionTestReport['results']; usages: Usage[] }

export async function runConnectionTest(deps: TestDeps, model: ModelRef, actor: ActorRef): Promise<TestRun | ConnectionTestCancelled> {
  const usages: Usage[] = [];
  const stopped = (): boolean => deps.signal?.aborted === true;
  const send = async (item: string, req: Omit<ModelRequest, 'model' | 'meta'>): Promise<ModelCallOutcome> => {
    const manifest = await deps.put(new TextEncoder().encode(JSON.stringify({ v: 1, test: 'connection', item })), 'application/json');
    const out = await deps.call({ ...req, model, meta: { purpose: 'test', scope: {}, actor, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } } });
    if (out.ok) usages.push(out.response.usage);
    return out;
  };

  const planned = connectionTestRequests(await deps.put(testImagePng(), 'image/png'));
  if (stopped()) return CANCELLED;
  const s = await send('stream', planned.stream);
  const stream: Item = s.ok ? { outcome: 'pass', callIds: [s.response.callId] } : failed(deps, s);

  const ask = planned.tools.messages[0];
  if (stopped()) return CANCELLED;
  const t1 = await send('tools', planned.tools);
  let tools: Item;
  if (!t1.ok) tools = failed(deps, t1);
  else {
    const call = t1.response.toolCalls.find((c) => c.name === TOOL.name);
    const color = call?.status === 'ok' && call.args !== null && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args['color'] : undefined;
    if (call === undefined || typeof color !== 'string' || color.toLowerCase() !== 'blue') {
      tools = { outcome: 'fail', callIds: [t1.response.callId], ...observed(deps, textOf(t1) || JSON.stringify(t1.response.toolCalls.map((c) => [c.name, c.argsText]))), hint: '回复里没有参数为 blue 的 record_color 结构化调用' };
    } else {
      const t2 = await send('tools', {
        ...planned.tools,
        messages: [...(ask === undefined ? [] : [ask]), t1.response.message, { role: 'tool', content: [{ type: 'tool_result', toolCallId: call.toolCallId, providerCallId: call.providerCallId, content: [{ type: 'text', text: '已记录' }], isError: false }] }],
      });
      tools = t2.ok ? { outcome: 'pass', callIds: [t1.response.callId, t2.response.callId], ...observed(deps, textOf(t2)) } : failed(deps, t2, [t1.response.callId]);
    }
  }

  if (stopped()) return CANCELLED;
  const i = await send('images', planned.images);
  const images: Item = !i.ok ? failed(deps, i) : /red/i.test(textOf(i))
    ? { outcome: 'pass', callIds: [i.response.callId], ...observed(deps, textOf(i)) }
    : { outcome: 'fail', callIds: [i.response.callId], ...observed(deps, textOf(i)), hint: '回答里没有 red：图片可能被丢掉或换成了文字' };
  return stopped() ? CANCELLED : { results: { stream, tools, images }, usages };
}

/** The amount reported is the sum of three transfers; no one is used reported And then the sum down to partial Not once.missing. */
export function sumUsage(usages: readonly Usage[]): Usage {
  const total: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: usages.length === 0 ? 'missing' : 'reported' };
  for (const u of usages) {
    total.input += u.input; total.output += u.output; total.cacheRead += u.cacheRead; total.cacheWrite += u.cacheWrite; total.reasoning += u.reasoning;
    if (u.quality !== 'reported') total.quality = 'partial';
  }
  return total;
}
