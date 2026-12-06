// 纯的写法：同名的属性、声明、类型、注释与字符串都不报；排过序的 Object.keys、只取 .length 不报。
import { schema, type EventEnvelope } from '@product/protocol';
import type { Port } from '@product/contracts';
import { helper } from './helper.js';
import { scene } from './scene/index.js';

interface Clockish { Date: string; process: number; performance?: boolean; fetch(): void }
type Later = ReturnType<typeof Date.now>;
let pending: Date | undefined;

export function fine(state: Record<string, number>, c: Clockish, e: EventEnvelope, p: Port): unknown[] {
  const sorted = Object.keys(state).sort();
  const pairs = (Object.entries(state) as [string, number][]).toSorted((x, y) => (x[0] < y[0] ? -1 : 1));
  const size = Object.values(state).length;
  const rounded = Math.floor(1.5) + Math.max(1, 2) + Math['abs'](-1);
  const fields = { fetch: 1, console: 2, Date: 3 };
  const processes = { running: true };
  const label = 'Date.now() 和 Math.random() 写在字符串里';
  for (const key of sorted) fields.fetch += key.length;
  return [pairs, size, rounded, fields.console, c.Date, c.process, processes, e.seq, p, schema, helper, scene, label, pending, state.process];
}

export function make(text: string): { modelText: string } {
  return { modelText: text };
}

export type Kept = Later;
