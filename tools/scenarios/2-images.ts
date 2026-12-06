// Scene 2-image-convert / 2-image-plain (12 Section 5.5 2-22).
// Only PNG, JPEG, the long edge 2048 model, received by the plugin server on 127.0.0.1.
// There are supporting procedures: WebP, GIF Convert PNG 6,000 pixels.PNG We're gonna get to 2048, and the original figure is still big.
// No supporting program: all three are replaced by one line of text, and call them as usual.
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import type { SecretStore } from '@product/contracts';
import type { AgentId, BlobRef, EventEnvelope, JsonValue, ProviderConfig, TaskId } from '@product/protocol';
import { json, parseJson } from '@product/protocol';
import {
  fakeSecret, SCRIPTED_HTTP_SLOT, scriptedHttpConfig, SeededIds, startScriptedServer, type ScriptedServer,
} from '@product/testkit';
import { isEvent, Scenario, USER } from './harness.js';

export const CONVERT_SCRIPT = '2-image-convert';
export const PLAIN_SCRIPT = '2-image-plain';

const GIF = Buffer.from('47494638396101000100800000ffffff00000021f90401000000002c00000000010001000002024401003b', 'hex');
const WEBP = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 'base64');
const EDGE = 2048;

export type ImageExpect = 'converted' | 'replaced';

export interface ImageRun {
  readonly events: readonly { readonly seq: number; readonly type: string }[];
  readonly notes: string[];
  readonly problems: string[];
  readonly verify: { readonly result: string; readonly failed: readonly string[] };
}

interface Original { readonly name: string; readonly bytes: Uint8Array; readonly blob: BlobRef }

function widePng(width: number, height: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((1 + width * 3) * height);
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length, 0);
    const name = Buffer.from(type);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0, 0);
    return Buffer.concat([head, name, data, sum]);
  };
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Uint8Array(Buffer.concat([
    sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}

function defaultAgent(events: readonly EventEnvelope[]): AgentId {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  throw new Error('没有默认 Agent');
}

function taskOf(e: EventEnvelope): unknown {
  return typeof e.data === 'object' && e.data !== null ? Reflect.get(e.data, 'taskId') : undefined;
}

function ended(taskId: TaskId): (all: readonly EventEnvelope[]) => boolean {
  return (all) => all.some((e) => (
    (e.type === 'task.completed' || e.type === 'task.failed' || e.type === 'task.cancelled') && taskOf(e) === taskId
  ));
}

function asRecord(value: JsonValue | undefined): Record<string, JsonValue> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

function pngWidth(b64: string): number | undefined {
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return undefined;
  return buf.readUInt32BE(16);
}

interface WireImage { readonly mime: string; readonly width?: number }

function wireImages(body: string): { images: WireImage[]; replacedLines: number } | undefined {
  const parsed = parseJson(body, json());
  if (!parsed.ok) return undefined;
  const images: WireImage[] = [];
  let replacedLines = 0;
  const walk = (value: JsonValue): void => {
    if (typeof value === 'string') {
      if (value.includes('没有发给模型')) replacedLines += 1;
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    const row = asRecord(value);
    if (row === undefined) return;
    if (row['type'] === 'image') {
      const source = asRecord(row['source']);
      const mime = source?.['media_type'];
      const data = source?.['data'];
      if (typeof mime === 'string') {
        const width = typeof data === 'string' ? pngWidth(data) : undefined;
        images.push(width === undefined ? { mime } : { mime, width });
      }
    }
    for (const child of Object.values(row)) walk(child);
  };
  walk(parsed.value);
  return { images, replacedLines };
}

function limitImages(config: ProviderConfig): ProviderConfig {
  return {
    ...config,
    models: config.models.map((model) => ({
      ...model,
      caps: {
        ...model.caps,
        catalog: {
          ...model.caps.catalog,
          input: {
            images: true,
            imageTypes: ['image/png', 'image/jpeg'],
            maxImageEdgePx: EDGE,
            maxImageBytes: 5 * 1024 * 1024,
          },
        },
      },
    })),
  };
}

async function readBytes(s: Scenario, ref: BlobRef): Promise<Uint8Array | undefined> {
  const opened = await s.journal().blobs.open(ref);
  if ('purged' in opened) return undefined;
  const parts: Uint8Array[] = [];
  for await (const part of opened) parts.push(part);
  return Buffer.concat(parts);
}

function judgeWire(expect: ImageExpect, body: string, problems: string[], notes: string[]): void {
  const wire = wireImages(body);
  if (wire === undefined) {
    problems.push('夹具服务器记下的请求不是 JSON');
    return;
  }
  if (expect === 'converted') {
    if (wire.images.length !== 3) problems.push(`发出的请求里应有 3 张图，实际 ${wire.images.length}`);
    if (wire.replacedLines !== 0) problems.push('有辅助程序时不该把图换成文字');
    const bad = wire.images.filter((image) => image.mime !== 'image/png' && image.mime !== 'image/jpeg');
    if (bad.length > 0) problems.push(`发出的图还有原格式：${bad.map((image) => image.mime).join('、')}`);
    const widths = wire.images.map((image) => image.width).filter((width): width is number => width !== undefined);
    if (widths.length !== 3) problems.push('发出的图里有的读不出 PNG 宽');
    else if (widths.some((width) => width > EDGE)) problems.push(`发出的图长边仍超过 ${EDGE}`);
    else if (Math.max(...widths) !== EDGE) problems.push(`发出的图里没有缩到 ${EDGE} 的那张`);
    else notes.push(`夹具请求 3 张 ${wire.images.map((image) => image.mime).join('/')}，长边 ${widths.join('、')}`);
    return;
  }
  if (wire.images.length !== 0) problems.push(`没有辅助程序时不该发出图片，实际 ${wire.images.length} 张`);
  if (wire.replacedLines !== 3) problems.push(`应有 3 行“没有发给模型”，实际 ${wire.replacedLines}`);
  else notes.push('夹具请求里三张都换成了一行文字，没有图片');
}

function judgeFixes(expect: ImageExpect, call: EventEnvelope, problems: string[], notes: string[]): void {
  if (!isEvent(call, 'model.call_started')) return;
  const fixes = call.data.params.imageFixes;
  const want = expect === 'converted'
    ? { converted: 2, resized: 1, replaced: 0 }
    : { converted: 0, resized: 0, replaced: 3 };
  if (fixes === undefined) {
    problems.push('model.call_started 没有 imageFixes');
    return;
  }
  if (fixes.converted !== want.converted || fixes.resized !== want.resized || fixes.replaced !== want.replaced) {
    problems.push(`imageFixes 应为 ${JSON.stringify(want)}，实际 ${JSON.stringify(fixes)}`);
  } else notes.push(`imageFixes ${JSON.stringify(fixes)}`);
  if (!call.data.endpointHost.startsWith('127.0.0.1')) problems.push(`请求不是发到本机：${call.data.endpointHost}`);
  else notes.push(`endpointHost ${call.data.endpointHost}`);
}

/** Run it. Call the phone.expect Make sure the scenes are fully supported.*/
export async function playImages(s: Scenario, expect: ImageExpect): Promise<ImageRun> {
  const notes: string[] = [];
  const problems: string[] = [];
  const server: ScriptedServer = await startScriptedServer({ script: s.script, clock: s.clock });
  let agentId: AgentId | undefined;
  try {
    if (!server.url.startsWith('http://127.0.0.1:')) problems.push(`夹具服务器不在本机：${server.url}`);
    const secrets = s.service.kernel.slot('secrets') as SecretStore | undefined;
    const models = s.service.kernel.slot('models') as {
      saveProvider(cfg: ProviderConfig, actor: typeof USER): Promise<{ ok: boolean; errors?: { message: string }[] }>;
      setDefaultModel(ref: { providerId: string; modelId: string }, actor: typeof USER): Promise<void>;
    } | undefined;
    if (secrets === undefined || models === undefined) throw new Error('secrets 或 models 位置没有实现');
    await secrets.set(SCRIPTED_HTTP_SLOT, fakeSecret(expect === 'converted' ? 'img-convert' : 'img-plain'), USER);
    const saved = await models.saveProvider(limitImages(scriptedHttpConfig(s.script, server.url)), USER);
    if (!saved.ok) throw new Error(`夹具模型存不进去：${saved.errors?.map((e) => e.message).join('；') ?? ''}`);
    await models.setDefaultModel({ providerId: 'scripted-http', modelId: 'see' }, USER);
    notes.push(expect === 'converted' ? `真辅助程序，夹具 ${server.url}` : `没有辅助程序，夹具 ${server.url}`);

    agentId = defaultAgent(await s.events());
    const originals: Original[] = [];
    const inputs = [];
    for (const item of [
      { name: 'shot.webp', mime: 'image/webp', bytes: new Uint8Array(WEBP) },
      { name: 'shot.gif', mime: 'image/gif', bytes: new Uint8Array(GIF) },
      { name: 'wide.png', mime: 'image/png', bytes: widePng(6000, 1) },
    ]) {
      const blob = await s.journal().blobs.put(item.bytes, item.mime, { name: item.name });
      originals.push({ name: item.name, bytes: item.bytes, blob });
      inputs.push({ blob, name: item.name });
    }
    const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
    await s.orchestrator().createRootTask({
      taskId, request: '看看这三张图', workspace: s.dirs.workspace, mode: { kind: 'solo', agentId },
      userAttachments: inputs,
    }, USER);
    const events = await s.until(ended(taskId));
    const call = events.find((e) => isEvent(e, 'model.call_started') && e.scope.taskId === taskId);
    if (call === undefined) problems.push('没有发出模型调用');
    else judgeFixes(expect, call, problems, notes);
    const request = server.requests[0];
    if (request === undefined) problems.push('夹具服务器没有收到请求');
    else {
      if (!request.served && server.violations.length > 0) problems.push(`脚本对不上：${server.violations.join('；')}`);
      judgeWire(expect, request.body.toString('utf8'), problems, notes);
    }
    for (const original of originals) {
      const again = await readBytes(s, original.blob);
      if (again === undefined || Buffer.compare(again, original.bytes) !== 0) problems.push(`${original.name} 的原图大块内容变了`);
    }
    if (problems.every((p) => !p.includes('原图'))) notes.push('三张原图的大块内容都没变');
    if (events.some((e) => isEvent(e, 'task.failed') && taskOf(e) === taskId)) problems.push('任务失败了，调用没有照常走完');
    else if (events.some((e) => isEvent(e, 'task.completed') && taskOf(e) === taskId)) notes.push('调用照常发出，任务完成');

    const violations = s.scriptedViolations();
    if (violations.length > 0) problems.push(`进程内脚本违例：${violations.join('；')}`);
    await s.stop();
    const report = await s.verify();
    const failed = report.invariants
      .filter((one) => one.status === 'fail' || one.status === 'not_checked')
      .map((one) => `${one.id} ${one.status}`);
    if (report.result !== 'pass') problems.push(`replay-check 没通过：${report.result} ${failed.join('、')}`);
    else notes.push('replay-check 通过');
    return {
      events: events.map((e) => ({ seq: e.seq, type: e.type })),
      notes, problems, verify: { result: report.result, failed },
    };
  } finally {
    await server.close();
    if (agentId !== undefined) rmSync(join(tmpdir(), 'product-scratch', agentId), { recursive: true, force: true });
  }
}

export async function runImageCase(root: string, expect: ImageExpect): Promise<ImageRun> {
  const s = await Scenario.open({
    root,
    script: expect === 'converted' ? CONVERT_SCRIPT : PLAIN_SCRIPT,
    ...(expect === 'converted' ? { helperConvert: true } : {}),
  });
  try {
    return await playImages(s, expect);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      events: [], notes: [], problems: [`场景没跑完：${message}`],
      verify: { result: 'not_run', failed: [] },
    };
  } finally {
    await s.close();
  }
}
