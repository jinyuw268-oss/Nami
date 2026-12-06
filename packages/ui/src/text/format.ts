// 时间与时长的写法（07 第 3.5、12.1 节）。绝对时间只写“时:分:秒”（断开时服务器时间不可知，所以不写“{n} 秒前”）；
// 已过去的时长按整秒向下取，不倒数。时区由调用方给（页面里不给就用本机时区），测试里给 UTC，不依赖机器设置。
import type { EpochMs } from '@product/protocol';

/** 例：10:05:10。二十四小时制，午夜是 00。 */
export function formatClockTime(at: EpochMs, timeZone?: string): string {
  const format = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', ...(timeZone === undefined ? {} : { timeZone }),
  });
  return format.format(at);
}

const two = (n: number): string => String(n).padStart(2, '0');

/** 已 N 秒：8 秒、1 分 05 秒、1 小时 02 分。负数按 0（时间不倒退）。 */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} 分 ${two(total % 60)} 秒`;
  return `${Math.floor(minutes / 60)} 小时 ${two(minutes % 60)} 分`;
}
