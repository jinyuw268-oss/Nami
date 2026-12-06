// Public scaffolds for state container testing: false environment, fake client, world of toys, memory storage, memory address clips. Time is fully manually driven by the test (CR-08).
import type { AgentId, CommandId, MessageId, StreamFrame, TaskId } from '@product/protocol';
import { createFrameClock } from '../../src/clock/frameClock.js';
import { createServerClock } from '../../src/clock/serverTime.js';
import type { KeyValueStorage } from '../../src/store/persist.js';
import { createUiStore, type FragmentPort } from '../../src/store/store.js';
import { createFakeClient } from './fakeClient.js';
import { createFakeEnv } from './fakeEnv.js';
import { toyModel, toyProjection, toyStateAt, type ToyState } from './toyWorld.js';

export const AGENT: AgentId = 'agt_0123456789ABCDEFGHJKMNPQRS';
export const flush = async (): Promise<void> => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };
export const messageId = (n: number): MessageId => `msg_${String(800 + n).padStart(26, '0')}`;
export const taskId = (n: number): TaskId => `tsk_${String(900 + n).padStart(26, '0')}`;
export const cmdId = (n: number): CommandId => `cmd_${String(n).padStart(26, '0')}`;

export function helloFrame(serverTime: number): StreamFrame {
  return {
    kind: 'hello', protocol: 1, serverTime, headSeq: 0, projectionVersion: toyProjection.projectionVersion, transport: 'loopback',
    session: { scope: 'desktop' }, components: { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } },
    clock: { kind: 'live' }, warnings: [],
  };
}

export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem(k, v) { data.set(k, v); }, removeItem(k) { data.delete(k); } };
}

export function fakeFragment(hash = ''): FragmentPort & { hash: string; writes: string[]; fire(next: string): void } {
  const listeners = new Set<() => void>();
  const port = {
    hash,
    writes: [] as string[],
    read: () => port.hash,
    write(next: string) { port.hash = next; port.writes.push(next); },
    onChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    fire(next: string) { port.hash = next; for (const fn of [...listeners]) fn(); },
  };
  return port;
}

export function harness(options: { storage?: KeyValueStorage; fragment?: FragmentPort } = {}) {
  const env = createFakeEnv(1_000_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let next = 0;
  let taskCounter = 0;
  let messageCounter = 0;
  const store = createUiStore<ToyState>({
    client, world: toyModel, clock, server, newCommandId: () => cmdId(++next), newTaskId: () => taskId(++taskCounter), newMessageId: () => messageId(++messageCounter),
    ...(options.storage === undefined ? {} : { storage: options.storage }),
    ...(options.fragment === undefined ? {} : { fragment: options.fragment }),
  });
  let notified = 0;
  store.subscribe(() => { notified += 1; });
  return { env, server, clock, client, store, notifications: () => notified };
}

export async function started(options: Parameters<typeof harness>[0] = {}, atSeq = 2) {
  const h = harness(options);
  h.store.start();
  const stream = h.client.resolveBootstrap({ atSeq, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(atSeq) });
  await flush();
  h.env.runFrame();
  return { ...h, stream };
}

