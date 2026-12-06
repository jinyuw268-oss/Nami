// Pipeline messages between the shell and the machine service (08 Section 9.2): standard input (shell poaching service) and standard output (service poaching shell), one in each line JSON.
// This is the only frame definition of the conduit; who reads and writes the tunnel module of the core (10)SR-30 This paper only cares what the message looks like, how it's verified.
// It's the only information in both directions. I don't know.type The extra fields are miscalculated: the pipe is the same product at both ends, and the easing only takes the wrongs.
// Unrepeated values in validation questions: boot The password.ready The address of the login, start_helper The passwords are key.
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
  | { type: 'boot'; v: 1; bootSecret: string }                       // Must be the first line; confiscated within 5 seconds, service boot_secret_missing Quit
  | { type: 'mint_login_code'; id: number; holder?: LoginCodeHolder; ttlSec?: number }   // holder Default window; ttlSec Default 60 seconds
  | { type: 'stop'; reason: PipeStopReason; graceMs?: number }
  | OwnerConfirmResult
  | { type: 'folder_picked'; id: number; paths: string[] | null }    // null: You canceled.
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

const serial = integer({ min: 0 });             // The serial numbers of the service and the shell, each.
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

// loginUrl Only occurs when running alone (08 Section 9.4), and is http://127.0.0.1:<port>/#login= < Code >, Port with port Unanimously.
function readyIsConsistent(message: ServiceToShell): boolean {
  if (message.type !== 'ready' || message.loginUrl === undefined) return true;
  return message.mode === 'standalone' && message.loginUrl.startsWith(`http://127.0.0.1:${message.port}/#login=`);
}

export const serviceToShell: Schema<ServiceToShell> = named(
  'ServiceToShell',
  refine(serviceToShellUnion, 'ready.loginUrl 只在 standalone 出现，且是回环地址加 ready.port（08 第 9.4 节）', readyIsConsistent),
);

/** Parsing a line of standard input (excluding line breaks).JSON All of them are returned as a problem, not to be mistaken.*/
export function parseShellToServiceLine(line: string): Checked<ShellToService> {
  return parseJson(line, shellToService);
}

/** Parsing a line of standard output (excluding line breaks).*/
export function parseServiceToShellLine(line: string): Checked<ServiceToShell> {
  return parseJson(line, serviceToShell);
}

/** Encoding a line on a pipe: one JSON Add a new line.*/
export function encodePipeLine(message: ShellToService | ServiceToShell): string {
  return `${JSON.stringify(message)}\n`;
}
