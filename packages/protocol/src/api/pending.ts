// 还没定的几处（交接说明里逐条列出）。现在照文档写；用户定了、或 P0-04 改了 08，只改这个文件，
// 路由表测试、client 和以后的 gateway 跟着变。
import type { Seq } from '../envelope.js';
import { integer, type Checked } from '../schema.js';
import type { StreamTransport } from './frames.js';

const DECIMAL = /^(?:0|[1-9][0-9]*)$/;

function cursorOf(text: string | null, path: 'after' | 'Last-Event-ID'): Checked<Seq> {
  if (text === null) return { ok: true, value: 0 };
  const bad: Checked<Seq> = { ok: false, issues: [{ path, message: `${path} 应是非负的十进制整数` }] };
  if (!DECIMAL.test(text)) return bad;
  return integer({ min: 0 }).check(Number(text), path).ok ? { ok: true, value: Number(text) } : bad;
}

/** 08 第 8.1 节 D-15：after（查询串）和 Last-Event-ID（请求头）都可省，带了取较大者，都没带算 0。长轮询同样用它。 */
export function parseStreamAfter(after: string | null, lastEventId: string | null): Checked<Seq> {
  const fromQuery = cursorOf(after, 'after');
  if (!fromQuery.ok) return fromQuery;
  const fromHeader = cursorOf(lastEventId, 'Last-Event-ID');
  if (!fromHeader.ok) return fromHeader;
  return { ok: true, value: Math.max(fromQuery.value, fromHeader.value) };
}

/** 08 第 8.5、8.6 节（H-13；X0-06 的 E1 还没在真手机上测）：服务端默认提供的推送传输与预热字节。
 *  不成立时预热改 2048，仍不行就只给 ['poll']。 */
export const DEFAULT_STREAM_TRANSPORTS: readonly StreamTransport[] = Object.freeze(['sse', 'poll']);
export const DEFAULT_STREAM_PRIME_BYTES = 0;

/** 08 第 8.5 节“选哪个”：auto 模式认定 sse 被缓冲的条件。5 秒没收到 hello 是文档的数；“几帧同时到”文档没给数，
 *  暂定为连续 3 个心跳、相邻的到达间隔都小于 250 毫秒（正常是 1 秒一个）。 */
export const SSE_FALLBACK = Object.freeze({ helloTimeoutMs: 5000, burstHeartbeats: 3, burstGapMs: 250 });

/** 08 第 5.3 节：推送流条数上限，gateway 用。X0-06 第 4 条：E2 要同一部手机开 3 个标签页各一条流，与每台设备 2 条冲突。 */
export const STREAM_LIMITS = Object.freeze({ perDesktopSession: 3, perDevice: 2, perAddress: 6 });
