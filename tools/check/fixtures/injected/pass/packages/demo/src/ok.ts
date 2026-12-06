// 不应报的写法：注入的接口、Date 只当类型、同名的局部变量与属性、不涉及随机的 crypto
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

// 别名不涉及随机时不报；别名指向项目自己的对象也不报
const MathAlias = Math;
export const biggest = MathAlias.max(1, 2);
const webCrypto = globalThis.crypto;
export const subtle = webCrypto.subtle;
const fake = { random: (): number => 4, randomUUID: (): string => 'id-2' };
const fakeAlias = fake;
export const fixed = [fakeAlias.random(), fakeAlias.randomUUID()];
