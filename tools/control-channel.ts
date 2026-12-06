// 控制通道（11 第 7.1 节“控制命令”）：只给 T3b 的测试用，只经 dev:service --control <套接字> 进来，产品入口没有。
// 一行一个请求 { id, cmd, args }，一行一个回应 { id, ok, value } 或 { id, ok: false, error }；命令只有 clock.advance、clock.jump、clock.now。
// 受控时钟 = 真实时钟加一个偏移：命令之间服务照常走；advance 让到点的 sleep 按到期先后醒来，jump 只挪时间（可为负），不叫醒任何 sleep。
import fs from 'node:fs';
import net from 'node:net';
import type { Clock } from '@product/contracts';
import { integer, object, oneOf, optional, parseJson, string, union } from '@product/protocol';
import { markTestOnly } from '@product/testkit';

markTestOnly('@@test-only@@/control-channel');

interface Sleeper { deadline: number; wake(): void }

export class ControlledClock implements Clock {
  readonly #real: Clock;
  readonly #sleepers = new Set<Sleeper>();
  #offset = 0;

  constructor(real: Clock) {
    this.#real = real;
  }

  now(): number {
    return this.#real.now() + this.#offset;
  }

  sleep(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<void>((resolve, reject) => {
      const timer = new AbortController();
      const sleeper: Sleeper = { deadline: this.now() + ms, wake: () => finish(() => resolve()) };
      const onAbort = (): void => finish(() => reject(signal.reason));
      const finish = (settle: () => void): void => {
        if (!this.#sleepers.delete(sleeper)) return;
        signal.removeEventListener('abort', onAbort);
        timer.abort(new Error('受控时钟的 sleep 已结束'));
        settle();
      };
      this.#sleepers.add(sleeper);
      signal.addEventListener('abort', onAbort, { once: true });
      void this.#real.sleep(ms, timer.signal).then(sleeper.wake, (error: unknown) => {
        // 预期失败：sleep 已因 advance 叫醒或调用方取消而结束，真实的计时随之取消。
        if (!timer.signal.aborted) throw error;
      });
    });
  }

  advance(ms: number): number {
    this.#offset += ms;
    const due = [...this.#sleepers].filter((s) => s.deadline <= this.now()).sort((a, b) => a.deadline - b.deadline);
    for (const sleeper of due) sleeper.wake();
    return this.now();
  }

  jump(ms: number): number {
    this.#offset += ms;
    return this.now();
  }
}

const request = object({
  id: union(string(), integer()),
  cmd: oneOf(['clock.advance', 'clock.jump', 'clock.now']),
  args: object({ ms: optional(integer()) }),
});

/** 处理一行请求，返回一行回应（不带换行）。 */
export function handleControlLine(clock: ControlledClock, line: string): string {
  const parsed = parseJson(line, request);
  if (!parsed.ok) return JSON.stringify({ id: null, ok: false, error: `读不懂的请求：${parsed.issues.map((i) => `${i.path} ${i.message}`).join('；')}` });
  const { id, cmd, args } = parsed.value;
  if (cmd === 'clock.now') return JSON.stringify({ id, ok: true, value: clock.now() });
  if (args.ms === undefined) return JSON.stringify({ id, ok: false, error: `${cmd} 要带 args.ms` });
  if (cmd === 'clock.advance' && args.ms < 0) return JSON.stringify({ id, ok: false, error: 'clock.advance 的 ms 不能是负数，往回拨用 clock.jump' });
  return JSON.stringify({ id, ok: true, value: cmd === 'clock.advance' ? clock.advance(args.ms) : clock.jump(args.ms) });
}

export interface ControlServer { close(): Promise<void> }

/** 在 socketPath 上听；套接字只给当前用户。路径上已有文件就拒绝，不替别人删。 */
export async function startControlServer(socketPath: string, clock: ControlledClock): Promise<ControlServer> {
  if (fs.existsSync(socketPath)) throw new Error(`控制通道的套接字路径上已有文件：${socketPath}`);
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    let buffer = '';
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.trim() !== '') socket.write(`${handleControlLine(clock, line)}\n`);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => { server.off('error', reject); resolve(); });
  });
  fs.chmodSync(socketPath, 0o600);
  return {
    close: () => new Promise<void>((resolve, reject) => {
      for (const socket of sockets) socket.destroy();
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    }),
  };
}
