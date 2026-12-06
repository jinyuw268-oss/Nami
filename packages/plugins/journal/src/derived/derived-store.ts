// 派生数据 derived.db（01 第 6.1 节，可以整个删掉、下次启动重建；9.1 第 2 步）。阶段 1 只存推算快照：取“规则版本相同、序号不超过
// 当前末尾”的最新一份，调用方从它接着推算，没有就从分段开头推。大块内容索引、全文检索（trigram，V-01-4）随阶段 2 加。
// 打不开、完整性检查不过、结构版本不对、快照行还原不了，都当整份坏了：删掉重建，原因放在 rebuilt 里给调用方记日志。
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

/** 已有的文件能用就打开；不能用返回原因。 */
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
    // 预期失败：文件坏了或是旧结构（node:sqlite 的错误、上面的检查）。整份重建。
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

  /** 这次打开或用的过程中重建过就是原因，没有就是 undefined。 */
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

  /** 规则版本相同、atSeq 不超过 maxSeq 的最新一份。 */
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
