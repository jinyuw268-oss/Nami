// CR-10：事实库只归 plugins/journal；其他插件不碰 SQLite、不写事实表、不构造信封、不碰密钥库的受限方法。
import { DatabaseSync } from 'node:sqlite'; // expect: CR-10
import type { SecretStore } from '@product/contracts';

export const file = 'journal/journal-000001.db'; // expect: CR-10
export const sql = `INSERT INTO events (seq) VALUES (${1})`; // expect: CR-10
export const lower = 'insert into   events values (1)'; // expect: CR-10

export const forged = { seq: 7, id: 'evt_x', type: 'task.created', hash: 'ab' }; // expect: CR-10
const seq = 8;
const hash = 'cd';
export const shorthand = { seq, hash }; // expect: CR-10
export const quoted = { 'seq': 9, "hash": 'ef' }; // expect: CR-10
export function seal(n: number | undefined): unknown {
  return { seq: n ?? 0, hash: 'ff' }; // expect: CR-10
}

export async function peek(store: SecretStore): Promise<unknown> {
  await store.findByDigest('d'); // expect: CR-10
  const pick = store['use']; // expect: CR-10
  const { readPluginSecret } = store; // expect: CR-10
  return [DatabaseSync, pick, readPluginSecret];
}

export async function lazy(): Promise<unknown> {
  return import('node:sqlite'); // expect: CR-10
}
