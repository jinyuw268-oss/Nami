// A fact file (01 Section 6.1, 6.2): Form, cross-written original line, read by serial number, take the end, check trigger.
// Just access to the line that is stamped; serial number, Hash, verification is done by the appropriate level (01 sect. 6.7), not here.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Seq } from '@product/protocol';
import { ROW_COLUMNS, type EventRow, type StoredRow } from './row.js';
import { factsSchema, TRIGGERS } from './schema.js';

export type InsertResult = { ok: true } | { ok: false; message: string; code: string | undefined };

export interface ReadRange { afterSeq: Seq; untilSeq?: Seq; limit: number }

const INSERT = `INSERT INTO events (${ROW_COLUMNS.join(', ')}) VALUES (${ROW_COLUMNS.map(() => '?').join(', ')})`;

// killWhen This reading-only reader opens when the file appears.SQLite Now!database is locked,
// Forming or writing failed, 1-restart The subprocess is to exit code one, and it ends.
const BUSY_TIMEOUT_MS = 5_000;

// walTryBeginRead Competition wal Retry the index lock about 100 times (less than 10 seconds in total) and then throw it SQLITE_PROTOCOL
// (locking protocol It's not.busy_timeout I can wait.SQLITE_BUSY The other one was probably replaced with the few seconds of the lock.
// The whole operation can be taken once more. Only a limited number of more. The locks are still being thrown, not the mistakes covered.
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

  /** New Sub-document; file already available events The watch is open, not rebuilt.*/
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

  /** Read-only Open: WAL Read down at the same time as the writer (restart check, offline check).*/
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

  /** A batch of all or nothing; stopped by a trigger, disks full, etc. returned as a result.*/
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
      // Expected failure: SQLite The batch was rejected (trigger, constraint, read-only, disk full, I/O).node:sqlite I've been taking all these mistakes.code.
      if (!(error instanceof Error) || !('code' in error)) throw error;
      const errstr = 'errstr' in error && typeof error.errstr === 'string' ? error.errstr : undefined;
      return { ok: false, message: error.message, code: errstr ?? String(error.code) };
    }
  }

  read(range: ReadRange): StoredRow[] {
    const until = range.untilSeq ?? Number.MAX_SAFE_INTEGER;
    return withLockProtocolRetry(() => this.db.prepare('SELECT * FROM events WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?').all(range.afterSeq, until, range.limit));
  }

  /** The serial number and the Hashi (hexadecimal) at the end; the empty file is {or]seq: 0, hash: undefined }. */
  tail(): { seq: Seq; hash: string | undefined } {
    return withLockProtocolRetry(() => {
      const row = this.db.prepare('SELECT seq, hash FROM events ORDER BY seq DESC LIMIT 1').get();
      const seq = row?.['seq'];
      const hash = row?.['hash'];
      if (typeof seq !== 'number' || !(hash instanceof Uint8Array)) return { seq: 0, hash: undefined };
      return { seq, hash: Buffer.from(hash).toString('hex') };
    });
  }

  /** Three additional triggers not present (01 Section 6.3: no start-up without automatic re-establishment).*/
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
