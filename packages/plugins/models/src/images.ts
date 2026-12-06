// Photo preparation before dispatch (03 Section 2.1): Press imageTypes/ Long Edge / Byte Chart or Text.
// Converted by injection ImageConverter; when there is no conversion, all the changes are processed by "not issued." The original large blocks remain intact.
import type { BlobStore, ContentPart, EffectiveCapabilities, ImagePart, ModelMessage, ModelRequest, TextPart } from '@product/contracts';
import type { BlobRef, ImageType, SentParams } from '@product/protocol';

const DEFAULT_TYPES: readonly ImageType[] = ['image/png', 'image/jpeg'];
const TOTAL_BUDGET = 24 * 1024 * 1024; // Section 2.1 Article 7: After completion of the reformulation, base64 Previous total MB

export type ImageConvertFormat = 'png' | 'jpeg';

export interface ImageConvertArgs {
  bytes: Uint8Array;
  format: ImageConvertFormat;
  maxEdge?: number;
  quality?: number;
}

export type ImageConvertResult =
  | { ok: true; bytes: Uint8Array; width: number; height: number; mime: 'image/png' | 'image/jpeg' }
  | { ok: false; reason: 'unsupported' | 'failed' };

export type ImageConverter = (args: ImageConvertArgs) => Promise<ImageConvertResult>;

export type ImageFixes = NonNullable<SentParams['imageFixes']>;

export interface PrepareImagesInput {
  req: ModelRequest;
  caps: EffectiveCapabilities;
  blobs: Pick<BlobStore, 'open' | 'put'>;
  convert?: ImageConverter;
}

export interface PrepareImagesOutput {
  req: ModelRequest;
  fixes?: ImageFixes;
}

const SIGNATURES: { mime: ImageType; test(bytes: Uint8Array): boolean }[] = [
  { mime: 'image/png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  {
    mime: 'image/webp',
    test: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
      && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
];

function sniffMime(bytes: Uint8Array): ImageType | undefined {
  return SIGNATURES.find((s) => s.test(bytes))?.mime;
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 24) | ((bytes[at + 1] ?? 0) << 16) | ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
}

/** Open-only file header (03 Section 2.1 7): No decoding, no introduction of image libraries. The head is incomplete and size unknown.*/
function imageSize(bytes: Uint8Array, mime: ImageType | undefined): { w: number; h: number } | undefined {
  if (mime === 'image/png') {
    if (bytes.length < 24 || bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return undefined;
    const w = u32(bytes, 16);
    const h = u32(bytes, 20);
    return w > 0 && h > 0 ? { w, h } : undefined;
  }
  if (mime === 'image/gif') {
    if (bytes.length < 10) return undefined;
    const w = (bytes[6] ?? 0) | ((bytes[7] ?? 0) << 8);
    const h = (bytes[8] ?? 0) | ((bytes[9] ?? 0) << 8);
    return w > 0 && h > 0 ? { w, h } : undefined;
  }
  if (mime === 'image/jpeg') return jpegSize(bytes);
  if (mime === 'image/webp') return webpSize(bytes);
  return undefined;
}

function jpegSize(bytes: Uint8Array): { w: number; h: number } | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  let i = 2;
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) return undefined;
    while (bytes[i] === 0xff && i < bytes.length) i += 1;
    const marker = bytes[i] ?? 0;
    i += 1;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const len = ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const h = ((bytes[i + 3] ?? 0) << 8) | (bytes[i + 4] ?? 0);
      const w = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      return w > 0 && h > 0 ? { w, h } : undefined;
    }
    if (len < 2) return undefined;
    i += len;
  }
  return undefined;
}

function webpSize(bytes: Uint8Array): { w: number; h: number } | undefined {
  if (bytes.length < 30) return undefined;
  const tag = String.fromCharCode(bytes[12] ?? 0, bytes[13] ?? 0, bytes[14] ?? 0, bytes[15] ?? 0);
  if (tag === 'VP8X') {
    const w = 1 + ((bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16));
    const h = 1 + ((bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16));
    return { w, h };
  }
  if (tag === 'VP8 ') {
    const w = ((bytes[26] ?? 0) | ((bytes[27] ?? 0) << 8)) & 0x3fff;
    const h = ((bytes[28] ?? 0) | ((bytes[29] ?? 0) << 8)) & 0x3fff;
    return w > 0 && h > 0 ? { w, h } : undefined;
  }
  return undefined;
}

function asImageType(mime: string): ImageType | undefined {
  return (SIGNATURES.find((s) => s.mime === mime)?.mime);
}

async function readBytes(blobs: Pick<BlobStore, 'open'>, ref: BlobRef): Promise<Uint8Array | undefined> {
  const opened = await blobs.open(ref);
  if ('purged' in opened) return undefined;
  const chunks: Uint8Array[] = [];
  for await (const c of opened) chunks.push(c);
  return Buffer.concat(chunks);
}

function replaceText(hash: string): TextPart {
  return { type: 'text', text: `（图片 ${hash.slice(0, 12)} 没有发给模型：格式不收／图片太大）` };
}

function acceptedTypes(caps: EffectiveCapabilities): readonly ImageType[] {
  return caps.input.imageTypes ?? DEFAULT_TYPES;
}

function maxEdgeOf(caps: EffectiveCapabilities): number | undefined {
  const v = caps.input.maxImageEdgePx;
  return v === undefined || v === null ? undefined : v;
}

function maxBytesOf(caps: EffectiveCapabilities): number | undefined {
  const v = caps.input.maxImageBytes;
  return v === undefined || v === null ? undefined : v;
}

function formatOrBytesWork(mime: ImageType | undefined, size: number, types: readonly ImageType[], maxBytes: number | undefined): boolean {
  if (mime === undefined || !types.includes(mime)) return true;
  if (maxBytes !== undefined && size > maxBytes) return true;
  return false;
}

async function shrink(
  convert: ImageConverter,
  bytes: Uint8Array,
  maxEdge: number | undefined,
  maxBytes: number | undefined,
): Promise<ImageConvertResult & { resized: boolean } | { ok: false; reason: 'unsupported' | 'failed'; resized: boolean }> {
  let edge = maxEdge;
  let result = await convert({ bytes, format: 'jpeg', ...(edge === undefined ? {} : { maxEdge: edge }), quality: 85 });
  if (!result.ok) return { ...result, resized: true };
  if (maxBytes === undefined || result.bytes.byteLength <= maxBytes) return { ...result, resized: true };

  result = await convert({ bytes, format: 'jpeg', ...(edge === undefined ? {} : { maxEdge: edge }), quality: 70 });
  if (!result.ok) return { ...result, resized: true };
  if (maxBytes === undefined || result.bytes.byteLength <= maxBytes) return { ...result, resized: true };

  edge = Math.max(1, Math.floor((edge ?? Math.max(result.width, result.height)) / 2));
  result = await convert({ bytes, format: 'jpeg', maxEdge: edge, quality: 70 });
  if (!result.ok) return { ...result, resized: true };
  if (maxBytes !== undefined && result.bytes.byteLength > maxBytes) return { ok: false, reason: 'failed', resized: true };
  return { ...result, resized: true };
}

async function transformOne(
  part: ImagePart,
  caps: EffectiveCapabilities,
  blobs: Pick<BlobStore, 'open' | 'put'>,
  convert: ImageConverter | undefined,
): Promise<{ part: ContentPart; converted: number; resized: number; replaced: number; keptBytes: number }> {
  const types = acceptedTypes(caps);
  const maxEdge = maxEdgeOf(caps);
  const maxBytes = maxBytesOf(caps);
  const bytes = await readBytes(blobs, part.image);
  if (bytes === undefined) {
    return { part: replaceText(part.image.hash), converted: 0, resized: 0, replaced: 1, keptBytes: 0 };
  }
  const mime = sniffMime(bytes) ?? asImageType(part.image.mime);
  const dim = imageSize(bytes, mime);
  const overEdge = maxEdge !== undefined && dim !== undefined && Math.max(dim.w, dim.h) > maxEdge;
  const mustFix = formatOrBytesWork(mime, bytes.byteLength, types, maxBytes) || overEdge;
  const edgePass = convert !== undefined && maxEdge !== undefined;
  if (!mustFix && !edgePass) {
    return { part, converted: 0, resized: 0, replaced: 0, keptBytes: bytes.byteLength };
  }
  if (convert === undefined) {
    // No conversion method to change format, by byte or narrow the long edge (03 Section 2.1 Article 7)
    return { part: replaceText(part.image.hash), converted: 0, resized: 0, replaced: 1, keptBytes: 0 };
  }

  const formatMismatch = mime === undefined || !types.includes(mime);
  const overBytes = maxBytes !== undefined && bytes.byteLength > maxBytes;

  // Format acceptable but superbytes: JPEG Quality 85 → 70 → Halve Long Edge (03 Section 2.1 Article 7)
  if (overBytes && !formatMismatch) {
    const shrunk = await shrink(convert, bytes, maxEdge, maxBytes);
    if (!shrunk.ok) {
      return { part: replaceText(part.image.hash), converted: 0, resized: 0, replaced: 1, keptBytes: 0 };
    }
    const ref = await blobs.put(shrunk.bytes, shrunk.mime);
    return { part: { ...part, image: ref }, converted: 0, resized: 1, replaced: 0, keptBytes: shrunk.bytes.byteLength };
  }

  // Format to be rotated or only long-range: first, re-version to target format
  const format: ImageConvertFormat = formatMismatch ? 'png' : (mime === 'image/jpeg' ? 'jpeg' : 'png');
  const first = await convert({
    bytes,
    format,
    ...(maxEdge === undefined ? {} : { maxEdge }),
    ...(format === 'jpeg' ? { quality: 85 } : {}),
  });
  if (!first.ok) {
    return { part: replaceText(part.image.hash), converted: 0, resized: 0, replaced: 1, keptBytes: 0 };
  }
  const converted = formatMismatch ? 1 : 0;
  let resized = (!formatMismatch && first.bytes.byteLength !== bytes.byteLength) ? 1 : 0;
  if (maxBytes !== undefined && first.bytes.byteLength > maxBytes) {
    const shrunk = await shrink(convert, bytes, maxEdge, maxBytes);
    if (!shrunk.ok) {
      return { part: replaceText(part.image.hash), converted, resized: 0, replaced: 1, keptBytes: 0 };
    }
    const ref = await blobs.put(shrunk.bytes, shrunk.mime);
    return { part: { ...part, image: ref }, converted, resized: 1, replaced: 0, keptBytes: shrunk.bytes.byteLength };
  }
  const ref = await blobs.put(first.bytes, first.mime);
  return { part: { ...part, image: ref }, converted, resized, replaced: 0, keptBytes: first.bytes.byteLength };
}

async function mapContent(
  content: readonly ContentPart[],
  caps: EffectiveCapabilities,
  blobs: Pick<BlobStore, 'open' | 'put'>,
  convert: ImageConverter | undefined,
  budget: { left: number },
): Promise<{ content: ContentPart[]; converted: number; resized: number; replaced: number }> {
  let converted = 0;
  let resized = 0;
  let replaced = 0;
  const out: ContentPart[] = [];
  for (const p of content) {
    if (p.type === 'image') {
      if (budget.left <= 0) {
        out.push(replaceText(p.image.hash));
        replaced += 1;
        continue;
      }
      const one = await transformOne(p, caps, blobs, convert);
      converted += one.converted;
      resized += one.resized;
      replaced += one.replaced;
      if (one.part.type === 'image') budget.left -= one.keptBytes;
      out.push(one.part);
      continue;
    }
    if (p.type === 'tool_result') {
      const nested = await mapContent(p.content, caps, blobs, convert, budget);
      converted += nested.converted;
      resized += nested.resized;
      replaced += nested.replaced;
      out.push({ ...p, content: nested.content as (TextPart | ImagePart)[] });
      continue;
    }
    out.push(p);
  }
  return { content: out, converted, resized, replaced };
}

/** 03 Section 2.1 Article 7: Image parts in request for change; both 0 do not write fixes. */
export async function prepareImages(input: PrepareImagesInput): Promise<PrepareImagesOutput> {
  const budget = { left: TOTAL_BUDGET };
  let converted = 0;
  let resized = 0;
  let replaced = 0;
  const messages: ModelMessage[] = [];
  for (const m of input.req.messages) {
    const mapped = await mapContent(m.content, input.caps, input.blobs, input.convert, budget);
    converted += mapped.converted;
    resized += mapped.resized;
    replaced += mapped.replaced;
    messages.push({ ...m, content: mapped.content });
  }
  const fixes = (converted === 0 && resized === 0 && replaced === 0)
    ? undefined
    : { converted, resized, replaced };
  return { req: { ...input.req, messages }, ...(fixes === undefined ? {} : { fixes }) };
}
