// plugins/journal 是事实库的主人：引用 node:sqlite、写事实表、构造信封都可以。
import { DatabaseSync } from 'node:sqlite';

export const file = 'journal/journal-000001.db';
export const insert = `INSERT INTO events (seq, hash) VALUES (?, ?)`;
export const sealed = { seq: 1, hash: 'ab' };
export const db = DatabaseSync;
