// Time and length (07 Section 3.5,12.1). Absolute time only "minutes: seconds" (the server time is unknown when disconnected, so not written")n♪ A second ago ♪
// The length of the past is taken down by the whole second, not counting. Time zone is given by the caller (use the time zone in the page or not).UTC It's not dependent on the machine.
import type { EpochMs } from '@product/protocol';

/** Example: 10:05:10:24 hours at midnight.*/
export function formatClockTime(at: EpochMs, timeZone?: string): string {
  const format = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', ...(timeZone === undefined ? {} : { timeZone }),
  });
  return format.format(at);
}

const two = (n: number): string => String(n).padStart(2, '0');

/** Already N Seconds: 8 seconds, 1 minute, 05 seconds, 1 hour, 02 minutes. Negative number at 0 (time without backsliding).*/
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} 分 ${two(total % 60)} 秒`;
  return `${Math.floor(minutes / 60)} 小时 ${two(minutes % 60)} 分`;
}
