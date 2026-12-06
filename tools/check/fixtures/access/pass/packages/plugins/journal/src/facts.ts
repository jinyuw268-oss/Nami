// plugins/journal Owner of the fact-bank: Quote node:sqlite Write a fact sheet, build an envelope.
import { DatabaseSync } from 'node:sqlite';

export const file = 'journal/journal-000001.db';
export const insert = `INSERT INTO events (seq, hash) VALUES (?, ?)`;
export const sealed = { seq: 1, hash: 'ab' };
export const db = DatabaseSync;
