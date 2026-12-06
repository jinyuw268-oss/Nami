// Log file (11 Section 2.4): <Data Catalogue>/logs/Processes--dates--serial numbers.log The name of the process is service, shell, plugin-I'm sorry.
// Overwrite single file maxBytes or change new documents over time; retaining keepDays Days, no more than the total number of documents in the same process maxTotalBytes It's too late to start with the old ones.
// Date by UTC, from the infusion clock (CR-08 Don't use it.Date...writing is simultaneous addition: short log lines, same order as call.
import fs from 'node:fs';
import path from 'node:path';
import type { Clock } from '@product/contracts';
import type { LogSink } from './logger.js';

const DAY_MS = 86_400_000;
const MB = 1024 * 1024;

export interface FileLogSinkOptions {
  dir: string;
  process: string;
  clock: Clock;
  maxBytes?: number;
  keepDays?: number;
  maxTotalBytes?: number;
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** msecs UTC It's...YYYY-MM-DD (Howard Hinnant It's...civil_from_days). */
export function utcDate(ms: number): string {
  const z = Math.floor(ms / DAY_MS) + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

interface LogFile { name: string; date: string; seq: number }

export class FileLogSink implements LogSink {
  readonly #dir: string;
  readonly #process: string;
  readonly #clock: Clock;
  readonly #maxBytes: number;
  readonly #keepDays: number;
  readonly #maxTotalBytes: number;
  readonly #pattern: RegExp;
  #current: { file: LogFile; bytes: number } | undefined;

  constructor(opts: FileLogSinkOptions) {
    this.#dir = opts.dir;
    this.#process = opts.process;
    this.#clock = opts.clock;
    this.#maxBytes = opts.maxBytes ?? 20 * MB;
    this.#keepDays = opts.keepDays ?? 14;
    this.#maxTotalBytes = opts.maxTotalBytes ?? 100 * MB;
    const escaped = opts.process.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    this.#pattern = new RegExp(`^${escaped}-(\\d{4}-\\d{2}-\\d{2})-(\\d+)\\.log$`);
  }

  write(line: string): void {
    const text = `${line}\n`;
    const bytes = Buffer.byteLength(text);
    const today = utcDate(this.#clock.now());
    let current = this.#current;
    if (current === undefined || current.file.date !== today || (current.bytes > 0 && current.bytes + bytes > this.#maxBytes)) {
      current = this.#open(today, bytes);
      this.#current = current;
    }
    fs.appendFileSync(path.join(this.#dir, current.file.name), text, { mode: 0o600 });
    current.bytes += bytes;
  }

  #open(today: string, nextBytes: number): { file: LogFile; bytes: number } {
    fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
    const files = this.#list();
    const last = files.filter((f) => f.date === today).at(-1);
    let file: LogFile;
    let bytes = 0;
    if (last === undefined) {
      file = this.#named(today, 1);
    } else {
      bytes = fs.statSync(path.join(this.#dir, last.name)).size;
      const fits = this.#current?.file.name !== last.name && (bytes === 0 || bytes + nextBytes <= this.#maxBytes);
      file = fits ? last : this.#named(today, last.seq + 1);
      if (!fits) bytes = 0;
    }
    this.#prune(files, file, today);
    return { file, bytes };
  }

  #named(date: string, seq: number): LogFile {
    return { name: `${this.#process}-${date}-${seq}.log`, date, seq };
  }

  #list(): LogFile[] {
    const files: LogFile[] = [];
    for (const name of fs.readdirSync(this.#dir)) {
      const match = this.#pattern.exec(name);
      if (match?.[1] !== undefined && match[2] !== undefined) files.push({ name, date: match[1], seq: Number(match[2]) });
    }
    return files.sort((a, b) => (a.date === b.date ? a.seq - b.seq : a.date < b.date ? -1 : 1));
  }

  #prune(files: LogFile[], keep: LogFile, today: string): void {
    const cutoff = utcDate(this.#clock.now() - this.#keepDays * DAY_MS);
    const left: { file: LogFile; size: number }[] = [];
    for (const file of files) {
      if (file.name === keep.name) continue;
      const full = path.join(this.#dir, file.name);
      if (file.date < cutoff && file.date !== today) fs.rmSync(full, { force: true });
      else left.push({ file, size: fs.statSync(full).size });
    }
    const keepPath = path.join(this.#dir, keep.name);
    let total = left.reduce((sum, item) => sum + item.size, 0) + (fs.existsSync(keepPath) ? fs.statSync(keepPath).size : 0);
    for (const item of left) {
      if (total <= this.#maxTotalBytes) break;
      fs.rmSync(path.join(this.#dir, item.file.name), { force: true });
      total -= item.size;
    }
  }
}
