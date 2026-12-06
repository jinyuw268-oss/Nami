// sandbox 位置交出的对象（02 第 5.1 节，担任者一个对象同时实现 SandboxLauncher 和 HelperClient）。
// 常驻 HelperClient 仍待阶段 5（P5-02）：state 恒为 'down'；除 img.convert 外 call 以 unsupported 拒绝。
// img.convert：照 sandbox-probe 惯例每次起 product-helper img-convert 子进程，一行 JSON 进、一行 JSON 出。
import { spawn } from 'node:child_process';
import type { HelperArgs, HelperClient, HelperError, HelperErrorCode, HelperResult, SandboxLauncher } from '@product/contracts';
import {
  integer, object, oneOf, parseJson, string, type HelperCommand, type Schema,
} from '@product/protocol';

/** HelperClient.call 的拒绝：形状同 HelperError，retryable 恒为 false。 */
export class HelperUnsupportedError extends Error implements HelperError {
  readonly code = 'unsupported' as const;
  readonly retryable = false;

  constructor(command: string) {
    super(`辅助程序的长连接指令还没接入（${command}）；阶段 2 仅 img.convert 走一次性子命令`);
    this.name = 'HelperUnsupportedError';
  }
}

export class HelperImgConvertError extends Error implements HelperError {
  readonly code: HelperErrorCode;
  readonly retryable = false;

  constructor(code: HelperErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'HelperImgConvertError';
  }
}

export interface SandboxSlotOpts {
  /** product-helper 绝对路径；img.convert 一次性子命令要用。 */
  helperPath: string;
}

type ImgConvertResult = HelperResult<'img.convert'>;

const imgResultSchema: Schema<ImgConvertResult> = object({
  path: string(),
  size: integer({ min: 0 }),
  sha256: string(),
  width: integer({ min: 1 }),
  height: integer({ min: 1 }),
});

const imgErrorSchema: Schema<{ error: HelperErrorCode }> = object({
  error: oneOf([
    'bad_request', 'unsupported', 'io_error', 'deadline_exceeded', 'internal', 'cancelled',
  ] as const),
});

function firstLine(text: string): string {
  const trimmed = text.trim();
  const nl = trimmed.indexOf('\n');
  return nl === -1 ? trimmed : trimmed.slice(0, nl);
}

function readImgResult(text: string): ImgConvertResult {
  const checked = parseJson(firstLine(text), imgResultSchema);
  if (!checked.ok) throw new HelperImgConvertError('internal', 'img-convert 返回字段不对');
  return checked.value;
}

function readImgError(text: string): HelperErrorCode {
  const checked = parseJson(firstLine(text), imgErrorSchema);
  if (!checked.ok) return 'internal';
  return checked.value.error;
}

async function runImgConvert(helperPath: string, args: HelperArgs<'img.convert'>, deadlineMs?: number): Promise<ImgConvertResult> {
  const payload: Record<string, unknown> = {
    inPath: args.inPath,
    outPath: args.outPath,
    format: args.format,
  };
  if (args.maxEdge !== undefined) payload.maxEdge = args.maxEdge;
  if (args.quality !== undefined) payload.quality = args.quality;
  if (deadlineMs !== undefined) payload.deadlineMs = deadlineMs;

  const child = spawn(helperPath, ['img-convert'], { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  child.stdout.on('data', (chunk: Buffer) => { stdoutChunks.push(chunk); });
  child.stderr.on('data', (chunk: Buffer) => { stderrChunks.push(chunk); });

  const exited = new Promise<number | null>((resolve, reject) => {
    child.once('error', (error) => {
      reject(new HelperImgConvertError('internal', `${helperPath}：${error.message}`));
    });
    child.once('close', (code) => { resolve(code); });
  });

  child.stdin.end(`${JSON.stringify(payload)}\n`);
  const code = await exited;
  const stdout = Buffer.concat(stdoutChunks).toString('utf8');
  if (code === 0) {
    const line = firstLine(stdout);
    if (line === '') throw new HelperImgConvertError('internal', 'img-convert 成功但没有输出');
    return readImgResult(line);
  }
  const errText = firstLine(stdout) !== '' ? firstLine(stdout) : Buffer.concat(stderrChunks).toString('utf8');
  const codeName = errText.trim() !== '' ? readImgError(errText) : 'internal';
  throw new HelperImgConvertError(codeName, `img-convert 失败（${codeName}）`);
}

export function sandboxSlotImpl(launcher: SandboxLauncher, opts: SandboxSlotOpts): SandboxLauncher & HelperClient {
  return {
    probe: () => launcher.probe(),
    launch: (request) => launcher.launch(request),
    state: 'down',
    call: <C extends HelperCommand>(cmd: C, args: HelperArgs<C>, callOpts?: { deadlineMs?: number; signal?: AbortSignal }): Promise<HelperResult<C>> => {
      if (cmd !== 'img.convert') return Promise.reject(new HelperUnsupportedError(cmd));
      if (callOpts?.signal?.aborted) {
        return Promise.reject(new HelperImgConvertError('cancelled', 'img.convert 已取消'));
      }
      return runImgConvert(opts.helperPath, args as HelperArgs<'img.convert'>, callOpts?.deadlineMs) as Promise<HelperResult<C>>;
    },
    on: () => () => undefined,
    restart: () => Promise.resolve(),
  };
}
