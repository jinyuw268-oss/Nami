// P2-19:03 Section 2.1 Article 7 - Re-drawing of the preparatory phase / Unable to send (injection of conversion function; original large block content).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';
import type { BlobStore, EffectiveCapabilities, ModelRequest } from '@product/contracts';
import type { BlobRef } from '@product/protocol';
import { prepareImages, type ImageConverter } from '../src/images.js';

const PNG_MAGIC = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const WEBP_MAGIC = Uint8Array.of(
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
);
const GIF_MAGIC = Uint8Array.of(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

function hashOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function memoryBlobs(): BlobStore & { raw: Map<string, Uint8Array> } {
  const raw = new Map<string, Uint8Array>();
  return {
    raw,
    async put(data, mime) {
      const bytes = data instanceof Uint8Array ? data : Buffer.concat(await collect(data));
      const hash = hashOf(bytes);
      raw.set(hash, bytes);
      return { hash, size: bytes.byteLength, mime };
    },
    async open(ref) {
      const bytes = raw.get(ref.hash);
      if (bytes === undefined) return { purged: true as const };
      return (async function* () { yield bytes; })();
    },
    async stage() { throw new Error('stage unused'); },
  };
}

async function collect(data: AsyncIterable<Uint8Array>): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for await (const c of data) out.push(c);
  return out;
}

const BASE_CAPS: EffectiveCapabilities = {
  contextWindow: 64_000,
  maxOutputTokens: 4_000,
  input: { images: true, imageTypes: ['image/png', 'image/jpeg'], maxImageEdgePx: 1024, maxImageBytes: 200 },
  tools: { supported: true, parallel: true, choice: true },
  reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null },
  params: { temperature: true, topP: true, stop: true },
  caching: null,
  streamUsage: true,
  sources: {},
};

function reqWith(image: BlobRef): ModelRequest {
  return {
    model: { providerId: 'p', modelId: 'm' },
    messages: [{ role: 'user', content: [{ type: 'image', image }] }],
    meta: {
      purpose: 'step',
      scope: {},
      actor: { kind: 'system', module: 'test' },
      manifest: { hash: '0'.repeat(64), size: 2, mime: 'application/json' },
      includes: { instructions: [], messages: [], reports: [], notices: [] },
    },
  };
}

test('有替身转换：WebP 转成 PNG，记 converted；原图 blob 字节不变', async () => {
  const blobs = memoryBlobs();
  const original = await blobs.put(WEBP_MAGIC, 'image/webp');
  const convertedBytes = PNG_MAGIC;
  const convert: ImageConverter = async ({ format }) => {
    assert.equal(format, 'png');
    return { ok: true, bytes: convertedBytes, width: 8, height: 8, mime: 'image/png' };
  };
  const out = await prepareImages({ req: reqWith(original), caps: BASE_CAPS, blobs, convert });
  assert.deepEqual(out.fixes, { converted: 1, resized: 0, replaced: 0 });
  const part = out.req.messages[0]?.content[0];
  assert.ok(part?.type === 'image');
  assert.notEqual(part.image.hash, original.hash);
  assert.equal(part.image.mime, 'image/png');
  assert.deepEqual(blobs.raw.get(original.hash), WEBP_MAGIC);
  assert.deepEqual(blobs.raw.get(part.image.hash), convertedBytes);
});

test('有替身转换：GIF 只走转换（首帧由替身负责），记 converted', async () => {
  const blobs = memoryBlobs();
  const original = await blobs.put(GIF_MAGIC, 'image/gif');
  const convert: ImageConverter = async () => ({ ok: true, bytes: PNG_MAGIC, width: 1, height: 1, mime: 'image/png' });
  const out = await prepareImages({ req: reqWith(original), caps: BASE_CAPS, blobs, convert });
  assert.equal(out.fixes?.converted, 1);
  assert.equal(out.req.messages[0]?.content[0]?.type, 'image');
});

test('有替身转换：字节超限走 JPEG 质量步进，记 resized；原图不动', async () => {
  const blobs = memoryBlobs();
  const big = new Uint8Array(300);
  big.set(PNG_MAGIC, 0);
  const original = await blobs.put(big, 'image/png');
  const calls: { format: string; quality?: number; maxEdge?: number }[] = [];
  const convert: ImageConverter = async (args) => {
    calls.push({
      format: args.format,
      ...(args.quality === undefined ? {} : { quality: args.quality }),
      ...(args.maxEdge === undefined ? {} : { maxEdge: args.maxEdge }),
    });
    if (args.format === 'jpeg' && args.quality === 70) {
      return { ok: true, bytes: Uint8Array.of(0xff, 0xd8, 0xff, 0x00), width: 64, height: 64, mime: 'image/jpeg' };
    }
    return { ok: true, bytes: big, width: 2048, height: 2048, mime: args.format === 'jpeg' ? 'image/jpeg' : 'image/png' };
  };
  const out = await prepareImages({ req: reqWith(original), caps: BASE_CAPS, blobs, convert });
  assert.ok((out.fixes?.resized ?? 0) >= 1);
  assert.deepEqual(blobs.raw.get(original.hash), big);
  assert.ok(calls.some((c) => c.format === 'jpeg' && c.quality === 85));
  assert.ok(calls.some((c) => c.format === 'jpeg' && c.quality === 70));
  const part = out.req.messages[0]?.content[0];
  assert.ok(part?.type === 'image');
  assert.equal(part.image.mime, 'image/jpeg');
});

test('没有转换办法：WebP 换成 03 原文文字，记 replaced；调用请求仍可发出', async () => {
  const blobs = memoryBlobs();
  const original = await blobs.put(WEBP_MAGIC, 'image/webp');
  const out = await prepareImages({ req: reqWith(original), caps: BASE_CAPS, blobs });
  assert.deepEqual(out.fixes, { converted: 0, resized: 0, replaced: 1 });
  const part = out.req.messages[0]?.content[0];
  assert.ok(part?.type === 'text');
  assert.match(part.text, new RegExp(`（图片 ${original.hash.slice(0, 12)} 没有发给模型：格式不收／图片太大）`));
  assert.deepEqual(blobs.raw.get(original.hash), WEBP_MAGIC);
});

/** One for real.PNG: IHDR Writes the width, the pixels are black. Longer edges judge the header of the only file.*/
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

test('没有转换办法：长边 6000 的 PNG 换成一行文字，原图不动', async () => {
  const blobs = memoryBlobs();
  const bytes = widePng(6000, 1);
  const original = await blobs.put(bytes, 'image/png');
  const caps: EffectiveCapabilities = {
    ...BASE_CAPS,
    input: { images: true, imageTypes: ['image/png', 'image/jpeg'], maxImageEdgePx: 2048, maxImageBytes: 5_000_000 },
  };
  const out = await prepareImages({ req: reqWith(original), caps, blobs });
  assert.equal(out.fixes?.replaced, 1);
  const part = out.req.messages[0]?.content[0];
  assert.ok(part?.type === 'text');
  assert.match(part.text, /没有发给模型/);
  assert.deepEqual(blobs.raw.get(original.hash), bytes);
});

test('已在 imageTypes 内且未超字节、无 maxEdge 时原样保留，不写 imageFixes', async () => {
  const blobs = memoryBlobs();
  const original = await blobs.put(PNG_MAGIC, 'image/png');
  const caps: EffectiveCapabilities = {
    ...BASE_CAPS,
    input: { images: true, imageTypes: ['image/png', 'image/jpeg'], maxImageEdgePx: null, maxImageBytes: null },
  };
  const out = await prepareImages({ req: reqWith(original), caps, blobs });
  assert.equal(out.fixes, undefined);
  assert.deepEqual(out.req.messages[0]?.content[0], { type: 'image', image: original });
});
