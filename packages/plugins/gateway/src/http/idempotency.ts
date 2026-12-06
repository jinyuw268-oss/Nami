// 幂等表（08 第 7.2 节，D-08）：以（会话或设备，commandId）为键，存请求指纹、状态、完整响应、过期时间；只在内存里。
// 领域拒绝（4xx）也记下并回放；5xx 不记，重试由领域守卫兜底。重启间隙从记录重建（第 7 条）：rebuildIdempotency。
import { createHash } from 'node:crypto';
import type { Clock, GatewayHost } from '@product/contracts';
import { canonicalJson, type EpochMs, type EventEnvelope, type JsonValue, type Seq } from '@product/protocol';
import { jsonResponse, type ApiResponse } from './respond.js';

export const IDEMPOTENCY_LIMITS = Object.freeze({ retainMs: 24 * 60 * 60 * 1000, maxEntries: 20_000, waitMs: 10_000 });

export function fingerprintOf(method: string, path: string, params: JsonValue): string {
  const canonical = canonicalJson(params);
  if (!canonical.ok) throw new Error('请求参数写不成规范化 JSON：解码出来的参数只会是 JSON 值');
  return createHash('sha256').update(`${method}\n${path}\n${canonical.value}`, 'utf8').digest('hex');
}

interface Running { readonly state: 'running'; readonly fingerprint: string; readonly done: Promise<ApiResponse | undefined> }
interface Done { readonly state: 'done'; readonly fingerprint: string; readonly response: ApiResponse; readonly expiresAt: EpochMs }

export type Begun =
  | { kind: 'new'; finish(response: ApiResponse): void }
  | { kind: 'replay'; response: ApiResponse }
  | { kind: 'running'; wait(): Promise<ApiResponse | undefined> }
  | { kind: 'reused' };

function replayed(response: ApiResponse): ApiResponse {
  const body = response.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body) || 'error' in body) return response;
  return { ...response, body: { ...body, replayed: true } };
}

/** 从记录重建出的一项：写了哪些事件；deviceId 没有就是桌面发的（重启后桌面会话都是新的，按任一桌面会话认）。 */
interface Rebuilt { readonly deviceId?: string; readonly seqs: Seq[]; readonly expiresAt: EpochMs }

export class IdempotencyTable {
  readonly #clock: Clock;
  readonly #maxEntries: number;
  readonly #entries = new Map<string, Running | Done>();
  readonly #rebuilt = new Map<string, Rebuilt>();

  constructor(clock: Clock, options: { maxEntries?: number } = {}) {
    this.#clock = clock;
    this.#maxEntries = options.maxEntries ?? IDEMPOTENCY_LIMITS.maxEntries;
  }

  begin(owner: string, commandId: string, fingerprint: string): Begun {
    const key = `${owner}\n${commandId}`;
    const now = this.#clock.now();
    const found = this.#entries.get(key);
    if (found !== undefined && !(found.state === 'done' && found.expiresAt <= now)) {
      if (found.fingerprint !== fingerprint) return { kind: 'reused' };
      if (found.state === 'done') return { kind: 'replay', response: replayed(found.response) };
      return { kind: 'running', wait: () => this.#wait(found.done) };
    }
    const rebuilt = this.#rebuilt.get(commandId);
    if (rebuilt !== undefined && rebuilt.expiresAt > now && (rebuilt.deviceId === undefined ? !owner.startsWith('dev_') : rebuilt.deviceId === owner)) {
      this.#rebuilt.delete(commandId);
      const response = jsonResponse(200, { commandId, status: 'applied', seq: rebuilt.seqs.at(-1) ?? 0, events: [...rebuilt.seqs] });
      this.#store(key, { state: 'done', fingerprint, response, expiresAt: rebuilt.expiresAt });
      return { kind: 'replay', response: replayed(response) };
    }
    let settle: (response: ApiResponse | undefined) => void = () => undefined;
    const done = new Promise<ApiResponse | undefined>((resolve) => {
      settle = resolve;
    });
    this.#entries.set(key, { state: 'running', fingerprint, done });
    return {
      kind: 'new',
      finish: (response) => {
        if (response.status >= 500) this.#entries.delete(key);
        else this.#store(key, { state: 'done', fingerprint, response, expiresAt: this.#clock.now() + IDEMPOTENCY_LIMITS.retainMs });
        settle(response.status >= 500 ? undefined : replayed(response));
      },
    };
  }

  /** 只收“你”发起、带 commandId、还在保留期里的事件；同一个 commandId 的序号按先后排。 */
  restore(event: EventEnvelope): void {
    const { actor } = event;
    if (actor.kind !== 'user' || actor.commandId === undefined) return;
    const expiresAt = event.ts + IDEMPOTENCY_LIMITS.retainMs;
    if (expiresAt <= this.#clock.now()) return;
    const found = this.#rebuilt.get(actor.commandId);
    if (found !== undefined) found.seqs.push(event.seq);
    else this.#rebuilt.set(actor.commandId, { ...(actor.deviceId === undefined ? {} : { deviceId: actor.deviceId }), seqs: [event.seq], expiresAt });
  }

  async #wait(done: Promise<ApiResponse | undefined>): Promise<ApiResponse | undefined> {
    const timer = new AbortController();
    const timeout = this.#clock.sleep(IDEMPOTENCY_LIMITS.waitMs, timer.signal).then(() => undefined, (error: unknown) => {
      // 预期失败：先等到了结果，等待被取消。别的错误照常抛出。
      if (timer.signal.aborted) return undefined;
      throw error;
    });
    try {
      return await Promise.race([done, timeout]);
    } finally {
      timer.abort();
    }
  }

  #store(key: string, entry: Done): void {
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    if (this.#entries.size <= this.#maxEntries) return;
    for (const [candidate, value] of this.#entries) {
      if (value.state !== 'done') continue;
      this.#entries.delete(candidate);
      if (this.#entries.size <= this.#maxEntries) return;
    }
  }
}

/**
 * 启动时（监听之前）读一遍记录，把保留期里的命令写入的事件交给 restore（08 第 7.2 节）。
 * GatewayHost 只有 subscribe，所以从头读到此刻的末尾；只留带 commandId 的，不占多少内存。
*/
// TODO(P1-23-4)：从头整个读一遍；记录变大以后加按时间或序号范围读的接口，只读保留期里的。
export function rebuildIdempotency(host: GatewayHost, table: IdempotencyTable, clock: Clock): Promise<void> {
  const head = host.head();
  if (head === 0) return Promise.resolve();
  const since = clock.now() - IDEMPOTENCY_LIMITS.retainMs;
  return new Promise((resolve) => {
    let finished = false;
    let off: (() => void) | undefined;
    off = host.subscribe(0, (event) => {
      if (finished) return;
      if (event.ts > since) table.restore(event);
      if (event.seq < head) return;
      finished = true;
      off?.();
      resolve();
    });
    if (finished) off();
  });
}
