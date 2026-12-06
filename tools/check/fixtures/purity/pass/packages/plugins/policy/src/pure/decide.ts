import type { EventEnvelope } from '@product/protocol';
import { table } from './table.js';
export function decide(e: EventEnvelope): boolean {
  return table.includes(e.type);
}
