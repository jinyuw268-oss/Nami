// Shell log: `Time level ' content `, written in <Data Catalogue > /logs/shell.log (00 Section 3.7 logs/;10,11).
// Logs are the last line of defense, and the first caller should never have put the password on the address.ready The whole line is delivered in (Section 9.6, SR-43);
// Here's another dissension: all key modes in the protocol (in the case of the protocol)SECRET_PATTERNS) Add Address Snippet `#login=…`; line-to-line into spaces to prevent a message from forging multiple logs.
import fs from 'node:fs';
import path from 'node:path';
import { SECRET_PATTERNS } from '@product/protocol';
import type { Clock, ShellLog } from './deps.js';

export const REDACTED = '[已隐藏]';
const MAX_MESSAGE_CHARS = 2000;
const PATTERNS: readonly RegExp[] = [
  ...SECRET_PATTERNS.map((pattern) => new RegExp(pattern.regex, 'g')),
  /#login=[^\s"'<>]*/g,
];

export function redact(text: string): string {
  let out = text;
  for (const pattern of PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

export interface LogSink { write(line: string): void }

/** millisecond time stamp `2026-11-12T03:00:00.000Z`(UTC I'm not going to do it myself.Date: CR-08 No, no, no.packages/It's a direct hit.Date. */
export function isoTime(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  const rest = ms - days * 86_400_000;
  // Conversion of calendar dates (in millions of United States dollars)Howard Hinnant It's...civil_from_days)
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  const two = (n: number): string => String(n).padStart(2, '0');
  const hh = Math.floor(rest / 3_600_000);
  const mm = Math.floor((rest % 3_600_000) / 60_000);
  const ss = Math.floor((rest % 60_000) / 1000);
  const milli = String(rest % 1000).padStart(3, '0');
  return `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}T${two(hh)}:${two(mm)}:${two(ss)}.${milli}Z`;
}

export function createShellLog(deps: { clock: Clock; sink: LogSink }): ShellLog {
  const emit = (level: string, message: string): void => {
    const flat = redact(message).replace(/[\r\n]+/g, ' ');
    const clipped = flat.length > MAX_MESSAGE_CHARS ? `${flat.slice(0, MAX_MESSAGE_CHARS)}…` : flat;
    deps.sink.write(`${isoTime(deps.clock.now())} ${level} ${clipped}`);
  };
  return {
    info: (message) => emit('INFO', message),
    warn: (message) => emit('WARN', message),
    error: (message) => emit('ERROR', message),
  };
}

export const DEFAULT_LOG_MAX_BYTES = 5 * 1024 * 1024;

/**
 * additional writing documents;over maxBytes I'll just change the name of the existing one to `.1`Rewrite it again, so it's two sizes at most.
 * Directory 0700, file 0600. Unable to write and not to throw.failures It's for testing and diagnostics.
 */
export class FileLogSink implements LogSink {
  readonly #file: string;
  readonly #maxBytes: number;
  #failures = 0;

  constructor(dir: string, maxBytes = DEFAULT_LOG_MAX_BYTES, fileName = 'shell.log') {
    this.#file = path.join(dir, fileName);
    this.#maxBytes = maxBytes;
  }

  get failures(): number { return this.#failures; }

  write(line: string): void {
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true, mode: 0o700 });
      this.#rotateIfFull();
      fs.appendFileSync(this.#file, `${line}\n`, { mode: 0o600 });
    } catch {
      // Expected failure: Logs are not written (no access, disks are full). Logs cannot drag the shell down, so they do not throw out, only remember the number.
      this.#failures += 1;
    }
  }

  #rotateIfFull(): void {
    let size = 0;
    try {
      size = fs.statSync(this.#file).size;
    } catch {
      // Expected failure: the document does not exist, nothing to turn on.
      return;
    }
    if (size >= this.#maxBytes) fs.renameSync(this.#file, `${this.#file}.1`);
  }
}
