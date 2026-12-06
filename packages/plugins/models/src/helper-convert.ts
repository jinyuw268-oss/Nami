// ImageConverter ← HelperClient.call ('img.convert')(06b I'm sorry 4.9 Section).
// Bytes are entered through temporary files; the protocol shapes are not changed. No ancillary program or command failed by the caller pressing "not issued".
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
  /** The current server service has a temporary root (01 Section 6.4); every conversion to a self-constructed subdirectories is exhausted.*/
  stagingDir: string;
}

/** Write the memory in a picture.inPath- Yeah.sandbox Location HelperClient Read it back.outPath. */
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
      // Intended failure: the secondary program cannot be solved, IO/The duration/cancellation of the period of time, etc.
      const reason = helperFailReason(error);
      if (reason !== undefined) return { ok: false, reason };
      throw error;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
