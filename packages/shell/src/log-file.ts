// 外壳日志：每行 `时间 级别 内容`，写进 <数据目录>/logs/shell.log（00 第 3.7 节 logs/；10、11）。
// 日志是最后一道防线，前面的调用方本来就不该把口令、登录地址、ready 整行交进来（11 第 9.6 节，SR-43）；
// 这里再脱一次敏：协议里全部密钥模式（SECRET_PATTERNS）加地址片段 `#login=…`；换行折成空格，防止一条消息伪造出多行日志。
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

/** 毫秒时间戳 → `2026-11-12T03:00:00.000Z`（UTC）。自己算而不用 Date：CR-08 不许 packages/ 里直接碰全局 Date。 */
export function isoTime(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  const rest = ms - days * 86_400_000;
  // 公历日期换算（Howard Hinnant 的 civil_from_days）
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
 * 追加写文件；超过 maxBytes 就把现有的改名成 `.1`（覆盖上一份旧的）再重新写，所以最多占两份的大小。
 * 目录 0700、文件 0600。写不进去不抛错（日志不能拖垮外壳），失败的次数记在 failures 里供测试和诊断读。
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
      // 预期失败：日志盘写不进（没有权限、磁盘满）。日志不能拖垮外壳，所以不往外抛，只记次数。
      this.#failures += 1;
    }
  }

  #rotateIfFull(): void {
    let size = 0;
    try {
      size = fs.statSync(this.#file).size;
    } catch {
      // 预期失败：文件还不存在，没有什么要转。
      return;
    }
    if (size >= this.#maxBytes) fs.renameSync(this.#file, `${this.#file}.1`);
  }
}
