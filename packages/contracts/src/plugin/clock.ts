// 时钟、随机数、标识生成器（02 第 5.4 节）：由装配根经 PluginContext 注入，测试时换成 testkit 的
// FakeClock、SeededRandom、SeededIds（11 第 4.2 节）。一切超时、等待、重试都用 clock.sleep 排定，不直接用定时器（CR-08）。
import type { EpochMs, Id, IdPrefix } from '@product/protocol';

export interface Clock {
  now(): EpochMs;
  /** 等 ms 毫秒。signal 已触发或等待中触发时，以 signal.reason 拒绝（02 没写取消时怎么结束，暂定同 Node timers/promises）。 */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

/** [0, 1) 之间的数。 */
export interface Random { next(): number }

/** 标识的格式按 01 第 2.1 节：前缀_ 加 26 位时间有序的编码。 */
export interface IdGenerator { next<P extends IdPrefix>(prefix: P): Id<P> }
