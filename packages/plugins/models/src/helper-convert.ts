// ImageConverter ← HelperClient.call('img.convert')（06b 第 4.9 节）。
// 字节经暂存文件进、出；协议形状不改。没有辅助程序或指令失败时由调用方按「发不了」处理。
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HelperClient } from '@product/contracts';
import type { ImageConvertArgs, ImageConvertResult, ImageConverter } from './images.js';

const IMG_FAIL_CODES = new Set([
  'bad_request', 'unsupported', 'io_error', 'deadline_exceeded', 'cancelled', 'internal', 'helper_disconnected',
]);

function helperFailReason(error: unknown): 'unsupported' | 'failed' | undefined {
  if (!(error instanceof Error) || !('code' in error) || !('retryable' in error)) return undefined;
  const code = error.code;
  if (typeof code !== 'string' || !IMG_FAIL_CODES.has(code)) return undefined;
  return code === 'unsupported' ? 'unsupported' : 'failed';
}

export interface HelperConvertOpts {
  /** 本机服务暂存根（01 第 6.4 节）；每次转换自建子目录，用完删。 */
  stagingDir: string;
}

/** 把内存里的图写成 inPath，调 sandbox 位置的 HelperClient，再读回 outPath。 */
export function imageConverterFromHelper(
  helper: Pick<HelperClient, 'call'>,
  opts: HelperConvertOpts,
): ImageConverter {
  return async (args: ImageConvertArgs): Promise<ImageConvertResult> => {
    await mkdir(opts.stagingDir, { recursive: true });
    const dir = await mkdtemp(join(opts.stagingDir, 'img-'));
    const inPath = join(dir, 'in.bin');
    const outPath = join(dir, args.format === 'jpeg' ? 'out.jpg' : 'out.png');
    try {
      await writeFile(inPath, args.bytes);
      const result = await helper.call('img.convert', {
        inPath,
        outPath,
        format: args.format,
        ...(args.maxEdge === undefined ? {} : { maxEdge: args.maxEdge }),
        ...(args.quality === undefined ? {} : { quality: args.quality }),
      });
      const bytes = new Uint8Array(await readFile(result.path));
      return {
        ok: true,
        bytes,
        width: result.width,
        height: result.height,
        mime: args.format === 'jpeg' ? 'image/jpeg' : 'image/png',
      };
    } catch (error) {
      // 预期失败：辅助程序解不开、IO/期限/取消等 → 这张图发不了（03 第 2.1 节第 7 条）。
      const reason = helperFailReason(error);
      if (reason !== undefined) return { ok: false, reason };
      throw error;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
