// Source data derived.db (01 Section 6.1, can be deleted in its entirety, and next reconstruction is initiated; 9.1 Step 2). Phase 1
// The current "last copy of the end, from which the caller continues to extrapolate, without extrapolating from the beginning of the subparagraph... a large volume index, which is retrieved in full (see also the text).trigram, V-01-4) With Phase 2 plus.
// It's not open, it's complete, but the structure is wrong, the quick fix is not working, it's all broken: delete reconstruction, for reasons rebuilt Caller log.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { json, parseJson, snapshot, type Seq, type Snapshot } from '@product/protocol';

const FILE = 'derived.db';
const SCHEMA_VERSION = 'derived@1';
const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE snapshots (
  projection_version TEXT NOT NULL,
  at_seq INTEGER NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (projection_version, at_seq)
) STRICT;
`;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function removeFiles(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
}

function create(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('BEGIN IMMEDIATE');
  db.exec(SCHEMA);
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('schema', SCHEMA_VERSION);
  db.exec('COMMIT');
  return db;
}

/** Open existing files as soon as they are available; no reason to return.*/
function openExisting(file: string): { db: DatabaseSync } | { problem: string } {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    const check = db.prepare('PRAGMA quick_check').get()?.['quick_check'];
    if (check !== 'ok') throw new Error(`完整性检查不过：${String(check)}`);
    const schema = db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).get()?.['value'];
    if (schema !== SCHEMA_VERSION) throw new Error(`结构版本是 ${String(schema)}，要 ${SCHEMA_VERSION}`);
    return { db };
  } catch (error) {
    // Expected failure: documents are broken or old structures (node:sqlite The error, the check above. The whole reconstruction.
    db?.close();
    return { problem: messageOf(error) };
  }
}

export class DerivedStore {
  #db: DatabaseSync;
  readonly #file: string;
  #rebuilt: string | undefined;

  private constructor(file: string, db: DatabaseSync, rebuilt: string | undefined) {
    this.#file = file;
    this.#db = db;
    this.#rebuilt = rebuilt;
  }

  static open(dataDir: string): DerivedStore {
    const file = path.join(dataDir, FILE);
    if (!fs.existsSync(file)) return new DerivedStore(file, create(file), undefined);
    const opened = openExisting(file);
    if ('db' in opened) return new DerivedStore(file, opened.db, undefined);
    removeFiles(file);
    return new DerivedStore(file, create(file), `derived.db 已删掉重建：${opened.problem}`);
  }

  /** This time, it was rebuilt. It wasn't.undefined. */
  get rebuilt(): string | undefined {
    return this.#rebuilt;
  }

  #rebuild(problem: string): void {
    this.#db.close();
    removeFiles(this.#file);
    this.#db = create(this.#file);
    this.#rebuilt = `derived.db 已删掉重建：${problem}`;
  }

  saveSnapshot(snap: Snapshot): void {
    this.#db.prepare('INSERT OR REPLACE INTO snapshots (projection_version, at_seq, state) VALUES (?, ?, ?)')
      .run(snap.projectionVersion, snap.atSeq, JSON.stringify(snap.state));
  }

  /** The rules are the same, atSeq No more than maxSeq The latest.*/
  latestSnapshot(projectionVersion: string, maxSeq: Seq): Snapshot | undefined {
    const row = this.#db.prepare('SELECT at_seq, state FROM snapshots WHERE projection_version = ? AND at_seq <= ? ORDER BY at_seq DESC LIMIT 1')
      .get(projectionVersion, maxSeq);
    if (row === undefined) return undefined;
    const state = typeof row['state'] === 'string' ? parseJson(row['state'], json()) : undefined;
    const snap = state?.ok === true ? snapshot.check({ atSeq: row['at_seq'], projectionVersion, state: state.value }) : undefined;
    if (snap?.ok === true) return snap.value;
    this.#rebuild(`第 ${String(row['at_seq'])} 条快照还原不了`);
    return undefined;
  }

  close(): void {
    this.#db.close();
  }
}
