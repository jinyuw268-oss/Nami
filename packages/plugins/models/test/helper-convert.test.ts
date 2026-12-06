// P2-19 /ImageConverter The long run.HelperClient.call ('img.convert')(06b§ 4.9, then.prepareImages.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { HelperArgs, HelperClient, HelperError, HelperResult } from '@product/contracts';
import type { HelperCommand } from '@product/protocol';
import { imageConverterFromHelper } from '../src/helper-convert.js';
import { prepareImages, type ImageConverter } from '../src/images.js';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const WEBP_MAGIC = Uint8Array.of(
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
);

class FakeHelperError extends Error implements HelperError {
  readonly code: HelperError['code'];
  readonly retryable = false;
  constructor(code: HelperError['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'FakeHelperError';
  }
}

function fakeHelper(
  impl: (args: HelperArgs<'img.convert'>) => Promise<HelperResult<'img.convert'>> | HelperResult<'img.convert'>,
): Pick<HelperClient, 'call'> & { calls: HelperArgs<'img.convert'>[] } {
  const calls: HelperArgs<'img.convert'>[] = [];
  return {
    calls,
    call: async <C extends HelperCommand>(cmd: C, args: HelperArgs<C>): Promise<HelperResult<C>> => {
      assert.equal(cmd, 'img.convert');
      const imgArgs = args as HelperArgs<'img.convert'>;
      calls.push(imgArgs);
      return impl(imgArgs) as Promise<HelperResult<C>>;
    },
  };
}

test('imageConverterFromHelper：把字节写成 inPath，按 06b §4.9 调 img.convert，读回 outPath', async () => {
  const stagingDir = mkdtempSync(join(tmpdir(), 'models-img-'));
  try {
    const helper = fakeHelper(async (args) => {
      assert.equal(args.format, 'png');
      assert.equal(args.maxEdge, 512);
      assert.ok(readFileSync(args.inPath).equals(Buffer.from(WEBP_MAGIC)));
      writeFileSync(args.outPath, PNG_1X1);
      return { path: args.outPath, size: PNG_1X1.byteLength, sha256: 'a'.repeat(64), width: 1, height: 1 };
    });
    const convert = imageConverterFromHelper(helper, { stagingDir });
    const out = await convert({ bytes: WEBP_MAGIC, format: 'png', maxEdge: 512 });
    assert.equal(out.ok, true);
    if (!out.ok) return;
    assert.equal(out.mime, 'image/png');
    assert.equal(out.width, 1);
    assert.equal(out.height, 1);
    assert.deepEqual(Buffer.from(out.bytes), PNG_1X1);
    assert.equal(helper.calls.length, 1);
    assert.equal(helper.calls[0]?.format, 'png');
    assert.equal(helper.calls[0]?.maxEdge, 512);
    assert.equal(helper.calls[0]?.quality, undefined);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
});

test('imageConverterFromHelper：jpeg 带 quality；辅助程序 unsupported → ok:false', async () => {
  const stagingDir = mkdtempSync(join(tmpdir(), 'models-img-'));
  try {
    const helper = fakeHelper(() => {
      throw new FakeHelperError('unsupported', '解不开');
    });
    const convert = imageConverterFromHelper(helper, { stagingDir });
    const out = await convert({ bytes: WEBP_MAGIC, format: 'jpeg', quality: 85 });
    assert.deepEqual(out, { ok: false, reason: 'unsupported' });
    assert.equal(helper.calls[0]?.quality, 85);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
});

test('prepareImages 注入点：经 HelperClient 适配后 WebP 换成 PNG，记 converted', async () => {
  const stagingDir = mkdtempSync(join(tmpdir(), 'models-img-'));
  try {
    const helper = fakeHelper(async (args) => {
      writeFileSync(args.outPath, PNG_1X1);
      return { path: args.outPath, size: PNG_1X1.byteLength, sha256: 'b'.repeat(64), width: 1, height: 1 };
    });
    const convert: ImageConverter = imageConverterFromHelper(helper, { stagingDir });
    const raw = new Map<string, Uint8Array>();
    const hash = 'c'.repeat(64);
    raw.set(hash, WEBP_MAGIC);
    const blobs = {
      raw,
      async put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string) {
        const bytes = data instanceof Uint8Array ? data : Buffer.concat(await (async () => {
          const chunks: Uint8Array[] = [];
          for await (const c of data) chunks.push(c);
          return chunks;
        })());
        const h = 'd'.repeat(64);
        raw.set(h, bytes);
        return { hash: h, size: bytes.byteLength, mime };
      },
      async open(ref: { hash: string }) {
        const bytes = raw.get(ref.hash);
        if (bytes === undefined) return { purged: true as const };
        return (async function* () { yield bytes; })();
      },
      async stage() { throw new Error('unused'); },
    };
    const out = await prepareImages({
      req: {
        model: { providerId: 'p', modelId: 'm' },
        messages: [{ role: 'user', content: [{ type: 'image', image: { hash, size: WEBP_MAGIC.byteLength, mime: 'image/webp' } }] }],
        meta: {
          purpose: 'step',
          scope: {},
          actor: { kind: 'system', module: 'test' },
          manifest: { hash: '0'.repeat(64), size: 2, mime: 'application/json' },
          includes: { instructions: [], messages: [], reports: [], notices: [] },
        },
      },
      caps: {
        contextWindow: 8_000,
        maxOutputTokens: 1_000,
        input: { images: true, imageTypes: ['image/png', 'image/jpeg'], maxImageEdgePx: 1024, maxImageBytes: 10_000 },
        tools: { supported: true, parallel: true, choice: true },
        reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null },
        params: { temperature: true, topP: true, stop: true },
        caching: null,
        streamUsage: true,
        sources: {},
      },
      blobs,
      convert,
    });
    assert.deepEqual(out.fixes, { converted: 1, resized: 0, replaced: 0 });
    assert.equal(helper.calls[0]?.format, 'png');
    assert.deepEqual(raw.get(hash), WEBP_MAGIC);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
});
