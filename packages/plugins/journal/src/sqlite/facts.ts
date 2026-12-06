// 一个事实文件（01 第 6.1、6.2 节）：建表、按批写原始行、按序号读、取末尾、核对触发器。
// 只管存取已经盖好章的行；序号、哈希、校验由适配层负责（01 第 6.7 节），这里不算哈希链。
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Seq } from '@product/protocol';
import { ROW_COLUMNS, type EventRow, type StoredRow } from './row.js';
import { factsSchema, TRIGGERS } from './schema.js';

export type InsertResult = { ok: true } | { ok: false; message: string; code: string | undefined };

export interface ReadRange { afterSeq: Seq; untilSeq?: Seq; limit: number }

const INSERT = `INSERT INTO events (${ROW_COLUMNS.join(', ')}) VALUES (${ROW_COLUMNS.map(() => '?').join(', ')})`;

// killWhen 这类只读读取器在文件刚出现时就打开。没设等待时 SQLite 立刻回 database is locked，
// 建表或写入失败，1-restart 的子进程以退出码 1 结束。等对方把这次短锁放开。
const BUSY_TIMEOUT_MS = 5_000;

// walTryBeginRead 争用 wal 索引锁时自己重试约 100 次（合计不到 10 秒），然后抛 SQLITE_PROTOCOL
// （locking protocol）。这不是 busy_timeout 能等来的 SQLITE_BUSY：对方多半只是在拿锁的那几微秒被换出。
// 整段操作再做一次就能拿到。只再试有限次数，锁一直不放仍抛出去，不是把错误盖住。
const PROTOCOL_TRIES = 3;

function isLockProtocol(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.message.includes('locking protocol')) return true;
  return 'errstr' in error && error.errstr === 'locking protocol';
}

function withLockProtocolRetry<T>(fn: () => T): T {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return fn();
    } catch (error) {
      if (!isLockProtocol(error) || attempt === PROTOCOL_TRIES) throw error;
    }
  }
}

function openDatabase(file: string, readOnly: boolean): DatabaseSync {
  const db = readOnly ? new DatabaseSync(file, { readOnly: true }) : new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  return db;
}

export class FactsFile {
  private readonly db: DatabaseSync;

  private constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** 新建一个分段文件；文件已有 events 表时只打开，不重建。 */
  static create(file: string, opts: { firstSeq: Seq }): FactsFile {
    return withLockProtocolRetry(() => {
      const db = openDatabase(file, false);
      try {
        db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
        const exists = db.prepare(`SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get();
        if (exists === undefined) {
          db.exec('BEGIN IMMEDIATE');
          try {
            db.exec(factsSchema(opts.firstSeq));
            db.exec('COMMIT');
          } catch (error) {
            if (db.isTransaction) db.exec('ROLLBACK');
            throw error;
          }
        }
        return new FactsFile(db);
      } catch (error) {
        db.close();
        throw error;
      }
    });
  }

  /** 只读打开：WAL 下可与写入者同时读（重启核对、离线检查）。 */
  static openReadOnly(file: string): FactsFile {
    return new FactsFile(openDatabase(file, true));
  }

  settings(): { journalMode: string; synchronous: string } {
    return withLockProtocolRetry(() => {
      const mode = this.db.prepare('PRAGMA journal_mode').get()?.['journal_mode'];
      const sync = this.db.prepare('PRAGMA synchronous').get()?.['synchronous'];
      const SYNC_NAMES: readonly string[] = ['off', 'normal', 'full', 'extra'];
      return { journalMode: String(mode), synchronous: typeof sync === 'number' ? (SYNC_NAMES[sync] ?? String(sync)) : String(sync) };
    });
  }

  /** 一批全写或全不写；被触发器拦下、磁盘写满等都作为结果返回。 */
  insert(rows: readonly EventRow[]): InsertResult {
    try {
      return withLockProtocolRetry(() => {
        const statement = this.db.prepare(INSERT);
        this.db.exec('BEGIN IMMEDIATE');
        try {
          for (const row of rows) statement.run(...ROW_COLUMNS.map((column): SQLInputValue => row[column]));
          this.db.exec('COMMIT');
        } catch (error) {
          if (this.db.isTransaction) this.db.exec('ROLLBACK');
          throw error;
        }
        return { ok: true };
      });
    } catch (error) {
      // 预期失败：SQLite 拒绝了这批写入（触发器、约束、只读、磁盘满、I/O）。node:sqlite 的这类错误都带 code。
      if (!(error instanceof Error) || !('code' in error)) throw error;
      const errstr = 'errstr' in error && typeof error.errstr === 'string' ? error.errstr : undefined;
      return { ok: false, message: error.message, code: errstr ?? String(error.code) };
    }
  }

  read(range: ReadRange): StoredRow[] {
    const until = range.untilSeq ?? Number.MAX_SAFE_INTEGER;
    return withLockProtocolRetry(() => this.db.prepare('SELECT * FROM events WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?').all(range.afterSeq, until, range.limit));
  }

  /** 末尾的序号和哈希（十六进制）；空文件是 { seq: 0, hash: undefined }。 */
  tail(): { seq: Seq; hash: string | undefined } {
    return withLockProtocolRetry(() => {
      const row = this.db.prepare('SELECT seq, hash FROM events ORDER BY seq DESC LIMIT 1').get();
      const seq = row?.['seq'];
      const hash = row?.['hash'];
      if (typeof seq !== 'number' || !(hash instanceof Uint8Array)) return { seq: 0, hash: undefined };
      return { seq, hash: Buffer.from(hash).toString('hex') };
    });
  }

  /** 三个只追加触发器里不在的（01 第 6.3 节：不在就拒绝启动，不自动补建）。 */
  missingTriggers(): string[] {
    return withLockProtocolRetry(() => {
      const present = new Set(
        this.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'events'`).all().map((row) => row['name']),
      );
      return TRIGGERS.filter((name) => !present.has(name)).sort();
    });
  }

  close(): void {
    this.db.close();
  }
}
