// 外壳与本机服务之间的管道消息（08 第 9.2 节）：标准输入（外壳 → 服务）和标准输出（服务 → 外壳），每行一条 JSON。
// 这是这条管道唯一的分帧定义；谁来读写由内核的通道模块管（10 SR-30），本文件只管消息长什么样、怎么校验。
// 两个方向都只放这些消息，不认识的 type、多出的字段都算错：管道两端是同一个版本的产品，宽松只会放过错误。
// 校验问题里不复述值：boot 的口令、ready 的登录地址、start_helper 的口令都是密钥。
import type { ComponentsReport } from '../api/frames.js';
import { componentsReport } from '../api/frames.js';
import { loginCode } from '../api/shapes.js';
import { parseJson } from '../json.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, refine, string, union, type Checked, type Schema } from '../schema.js';
import {
  HANDSHAKE_FAILURES, JOURNAL_WRITE_FAILED, STARTING_PHASES,
  type FailedCode, type LoginCodeHolder, type RunMode, type StartingPhase, type PipeStopReason,
} from './handshake.js';
import { ownerConfirmRequest, ownerConfirmResult, type OwnerConfirmRequest, type OwnerConfirmResult } from './owner-confirm.js';

export type ShellToService =
  | { type: 'boot'; v: 1; bootSecret: string }                       // 必须是第一行；5 秒内没收到，服务以 boot_secret_missing 退出
  | { type: 'mint_login_code'; id: number; holder?: LoginCodeHolder; ttlSec?: number }   // holder 缺省 window；ttlSec 默认 60 秒
  | { type: 'stop'; reason: PipeStopReason; graceMs?: number }
  | OwnerConfirmResult
  | { type: 'folder_picked'; id: number; paths: string[] | null }    // null：你取消了
  | { type: 'helper_started'; id: number; ok: boolean; pid?: number; error?: string };

export type ServiceToShell =
  | { type: 'starting'; phase: StartingPhase }
  | { type: 'ready'; v: 1; apiVersion: number; port: number; pid: number; mode: RunMode; startedAt: number; loginUrl?: string }
  | { type: 'login_code'; id: number; code: string; expiresAt: number }
  | { type: 'failed'; code: FailedCode; message: string }
  | { type: 'stopping'; reason: PipeStopReason }
  | OwnerConfirmRequest
  | { type: 'components'; report: ComponentsReport }
  | { type: 'pick_folder'; id: number; purpose: string; multiple: boolean }
  | { type: 'start_helper'; id: number; port: number; secret: string };

const serial = integer({ min: 0 });             // 本机服务和外壳各自给的序号
const epochMs = integer({ min: 0 });
const port = integer({ min: 1, max: 65535 });
const pid = integer({ min: 1 });
const stopReason = named('PipeStopReason', oneOf(['user', 'shell', 'signal']));
const LOGIN_URL = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/#login=lgc_[A-Za-z0-9_-]{43}$/;

export const shellToService: Schema<ShellToService> = named('ShellToService', union(
  object({ type: literal('boot'), v: literal(1), bootSecret: loginCode }),
  object({ type: literal('mint_login_code'), id: serial, holder: optional(oneOf(['window', 'shell'])), ttlSec: optional(integer({ min: 1 })) }),
  object({ type: literal('stop'), reason: stopReason, graceMs: optional(integer({ min: 0 })) }),
  ownerConfirmResult,
  object({ type: literal('folder_picked'), id: serial, paths: union(array(string({ minLength: 1 })), literal(null)) }),
  object({ type: literal('helper_started'), id: serial, ok: boolean(), pid: optional(pid), error: optional(string()) }),
));

const serviceToShellUnion: Schema<ServiceToShell> = union(
  object({ type: literal('starting'), phase: oneOf(STARTING_PHASES) }),
  object({
    type: literal('ready'), v: literal(1), apiVersion: integer({ min: 1 }), port, pid, mode: oneOf(['desktop', 'standalone']), startedAt: epochMs,
    loginUrl: optional(string({ pattern: LOGIN_URL })),
  }),
  object({ type: literal('login_code'), id: serial, code: loginCode, expiresAt: epochMs }),
  object({ type: literal('failed'), code: oneOf([...HANDSHAKE_FAILURES, JOURNAL_WRITE_FAILED.code]), message: string() }),
  object({ type: literal('stopping'), reason: stopReason }),
  ownerConfirmRequest,
  object({ type: literal('components'), report: componentsReport }),
  object({ type: literal('pick_folder'), id: serial, purpose: string({ minLength: 1 }), multiple: boolean() }),
  object({ type: literal('start_helper'), id: serial, port, secret: string({ minLength: 1 }) }),
);

// loginUrl 只在单独运行时出现（08 第 9.4 节），并且就是 http://127.0.0.1:<port>/#login=<码>，端口与 port 一致。
function readyIsConsistent(message: ServiceToShell): boolean {
  if (message.type !== 'ready' || message.loginUrl === undefined) return true;
  return message.mode === 'standalone' && message.loginUrl.startsWith(`http://127.0.0.1:${message.port}/#login=`);
}

export const serviceToShell: Schema<ServiceToShell> = named(
  'ServiceToShell',
  refine(serviceToShellUnion, 'ready.loginUrl 只在 standalone 出现，且是回环地址加 ready.port（08 第 9.4 节）', readyIsConsistent),
);

/** 解析标准输入的一行（不含换行）。不是 JSON、不合格都作为问题返回，不抛错。 */
export function parseShellToServiceLine(line: string): Checked<ShellToService> {
  return parseJson(line, shellToService);
}

/** 解析标准输出的一行（不含换行）。 */
export function parseServiceToShellLine(line: string): Checked<ServiceToShell> {
  return parseJson(line, serviceToShell);
}

/** 编码成管道上的一行：一条 JSON 加换行。 */
export function encodePipeLine(message: ShellToService | ServiceToShell): string {
  return `${JSON.stringify(message)}\n`;
}
