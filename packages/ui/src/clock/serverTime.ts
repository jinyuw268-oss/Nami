// 服务器时间的估计（07 第 3.5 节）。界面里所有计时（“已 8 秒”“8 分钟后按拒绝处理”）都按服务器时间算：now = 本地时间 + 时差。
// 时差取最近 30 秒内各个 hello、heartbeat 帧里“服务器时间 − 收到时的本地时间”的最大值（网络延迟只会让收到的服务器时间偏旧）；
// 新估计与旧值相差不到 250 毫秒就不改，免得数字来回跳；now 永不倒退。断开时 now 停住（12.1），重新连上接着走。
// 暂定（07 第 3.5 节的两句话在断开前那 3 秒里互相冲突）：停在“最后一帧的服务器时间”与“已经给出去的最大值”里较大的一个，不倒退优先。
// 本文件不读任何时钟：本地时间由调用方传进来（CR-08）。倍速回放（hello.clock 为 replay_check）随阶段 3 的 P3-02，现在只做倍速 1。
import type { EpochMs } from '@product/protocol';

export const OFFSET_WINDOW_MS = 30_000;
export const OFFSET_HYSTERESIS_MS = 250;

export interface ServerClock {
  /** hello、heartbeat 帧到达时调：服务器在帧里写的时间，和收到它的那一刻的本地时间。 */
  observe(serverTime: EpochMs, localNow: EpochMs): void;
  /** 估计的服务器时间；不倒退；断开时停住。 */
  now(localNow: EpochMs): EpochMs;
  /** 断开：lastFrameAt 是最后收到的一帧的服务器时间，没收到过就停在此刻的估计。已经停住时不改。 */
  freeze(lastFrameAt: EpochMs | undefined, localNow: EpochMs): void;
  thaw(): void;
  readonly offsetMs: number;
  readonly frozen: boolean;
}

interface Sample { readonly at: EpochMs; readonly diff: number }

export function createServerClock(): ServerClock {
  let samples: Sample[] = [];
  let offset: number | undefined;
  let floor = Number.NEGATIVE_INFINITY;
  let frozenAt: EpochMs | undefined;

  const estimate = (localNow: EpochMs): EpochMs => localNow + (offset ?? 0);

  return {
    observe(serverTime, localNow) {
      samples = samples.filter((sample) => localNow - sample.at <= OFFSET_WINDOW_MS);
      samples.push({ at: localNow, diff: serverTime - localNow });
      const best = Math.max(...samples.map((sample) => sample.diff));
      if (offset === undefined || Math.abs(best - offset) >= OFFSET_HYSTERESIS_MS) offset = best;
    },
    now(localNow) {
      if (frozenAt !== undefined) return frozenAt;
      // 还没收到过服务器时间：没有依据，先按本地时间给，不抬高“不倒退”的下限；
      // 否则本地时间比服务器时间晚时，下限被抬在本地时间上，之后的估计永远追不上服务器（样例预览里“已等 1237 小时”就是这样来的）。
      if (offset === undefined) return localNow;
      floor = Math.max(floor, estimate(localNow));
      return floor;
    },
    freeze(lastFrameAt, localNow) {
      if (frozenAt !== undefined) return;
      frozenAt = Math.max(floor, lastFrameAt ?? estimate(localNow));
      floor = frozenAt;
    },
    thaw() {
      frozenAt = undefined;
    },
    get offsetMs() {
      return offset ?? 0;
    },
    get frozen() {
      return frozenAt !== undefined;
    },
  };
}
