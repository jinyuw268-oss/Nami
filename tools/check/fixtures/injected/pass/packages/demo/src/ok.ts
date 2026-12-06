// The way it should be written: the interface of injection, the way it is written, the way it is written.Date Only type, local variables and properties with the same name, not random crypto
import { createHash } from 'node:crypto';

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface Random {
  next(): number;
}

export function stamp(clock: Clock): number {
  return clock.now();
}

export function jitter(random: Random): number {
  return random.next() * 10;
}

export function format(date: Date): string {
  return date.toISOString();
}

const performance = { mark: 1 };
export const mark = performance.mark;

export class FakeClock implements Clock {
  constructor(private time: number) {}
  now(): number {
    return this.time;
  }
  sleep(ms: number): Promise<void> {
    this.time += ms;
    return Promise.resolve();
  }
}

const ids = { randomUUID: (): string => 'id-1' };
export const id = ids.randomUUID();
export const hash = createHash('sha256');
export const holder = { setTimeout: 1, Date: 2 };
export const limit = holder.setTimeout + holder.Date;

// Alias do not include random reporting; aliases are not reported on the project ' s own subjects
const MathAlias = Math;
export const biggest = MathAlias.max(1, 2);
const webCrypto = globalThis.crypto;
export const subtle = webCrypto.subtle;
const fake = { random: (): number => 4, randomUUID: (): string => 'id-2' };
const fakeAlias = fake;
export const fixed = [fakeAlias.random(), fakeAlias.randomUUID()];
