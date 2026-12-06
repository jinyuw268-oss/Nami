// 超时与自动重试（03 第 6.2、6.3 节）：纯函数，不读时钟；随机数由调用方注入（CR-08），测试时确定。
import type { Random } from '@product/contracts';
import type { ModelFailureKind, ModelTimeouts } from '@product/protocol';

export const CLOUD_TIMEOUTS: ModelTimeouts = { connectMs: 15_000, noResponseMs: 60_000, firstOutputMs: 600_000, totalMs: 3_600_000 };
export const LOCAL_TIMEOUTS: ModelTimeouts = { connectMs: 60_000, noResponseMs: 300_000, firstOutputMs: 600_000, totalMs: 3_600_000 };
const RETRY_CONNECT_CAP_MS = 10_000;

/** layers 从高到低：模型的设置、服务商的设置、目录里模型的默认、目录里服务商的默认；other 按云端（暂定）。 */
export function resolveTimeouts(kind: 'cloud' | 'local' | 'other', layers: readonly (Partial<ModelTimeouts> | undefined)[]): ModelTimeouts {
  const out: ModelTimeouts = { ...(kind === 'local' ? LOCAL_TIMEOUTS : CLOUD_TIMEOUTS) };
  for (const key of ['connectMs', 'noResponseMs', 'firstOutputMs', 'totalMs'] as const) {
    const set = layers.find((layer) => layer?.[key] !== undefined)?.[key];
    if (set !== undefined) out[key] = set;
  }
  return out;
}

export function retryTimeouts(t: ModelTimeouts): ModelTimeouts {
  return { ...t, connectMs: Math.min(t.connectMs, RETRY_CONNECT_CAP_MS) };
}

type Bucket = 'network' | 'network_after_output' | 'rate_limit' | 'overloaded';

export type RetryPolicy = Record<Bucket, { max: number; delaysMs: number[] }> & { jitterPermille: number; maxServerWaitMs: number };

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  network: { max: 2, delaysMs: [1_000, 2_000] },
  network_after_output: { max: 1, delaysMs: [1_000] },
  rate_limit: { max: 3, delaysMs: [5_000, 15_000, 45_000] },
  overloaded: { max: 3, delaysMs: [2_000, 8_000, 30_000] },
  jitterPermille: 200,
  maxServerWaitMs: 120_000,
};

/** 连接测试每项不重试（03 第 10.1 节）。 */
export const NO_RETRY_POLICY: RetryPolicy = {
  network: { max: 0, delaysMs: [] }, network_after_output: { max: 0, delaysMs: [] }, rate_limit: { max: 0, delaysMs: [] }, overloaded: { max: 0, delaysMs: [] },
  jitterPermille: 0, maxServerWaitMs: 0,
};

export interface RetryInput {
  kind: ModelFailureKind;
  /** 这次调用已经重试过几次。 */
  retriesSoFar: number;
  hadOutput: boolean;
  /** timeout 里只有连接超时自动重试。 */
  connectTimeout: boolean;
  retryAfterMs?: number;
}

/** retryable：不自动重试时，这种失败过一会儿再试有没有用（暂定为 network、timeout、rate_limit、overloaded 四种）。 */
export type RetryDecision = { retry: true; delayMs: number } | { retry: false; retryable: boolean };

const TRANSIENT: ReadonlySet<ModelFailureKind> = new Set(['network', 'timeout', 'rate_limit', 'overloaded']);

function bucketOf(input: RetryInput): Bucket | undefined {
  if (input.kind === 'network') return input.hadOutput ? 'network_after_output' : 'network';
  if (input.kind === 'timeout') return input.connectTimeout ? 'network' : undefined;
  if (input.kind === 'rate_limit' || input.kind === 'overloaded') return input.kind;
  return undefined;
}

export function decideRetry(input: RetryInput, policy: RetryPolicy, random: Random): RetryDecision {
  const retryable = TRANSIENT.has(input.kind);
  const bucket = bucketOf(input);
  if (bucket === undefined) return { retry: false, retryable };
  const rule = policy[bucket];
  if (input.retriesSoFar >= rule.max) return { retry: false, retryable };
  const serverWait = bucket === 'rate_limit' || bucket === 'overloaded' ? input.retryAfterMs : undefined;
  if (serverWait !== undefined) {
    return serverWait > policy.maxServerWaitMs ? { retry: false, retryable } : { retry: true, delayMs: serverWait };
  }
  const base = rule.delaysMs[Math.min(input.retriesSoFar, rule.delaysMs.length - 1)] ?? 0;
  if (bucket === 'network' || bucket === 'network_after_output') return { retry: true, delayMs: base };
  const spread = (random.next() * 2 - 1) * (policy.jitterPermille / 1000);
  return { retry: true, delayMs: Math.round(base * (1 + spread)) };
}
