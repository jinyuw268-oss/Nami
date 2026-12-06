// (listed in the handover notes by article)... now written in the document; the user ordered, or P0-04 Changed 08, only changed this file.
// The road map test, client And the rest.gateway Follow the change.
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

/** Section 8.1 D-15: after (Query string) and Last-Event-ID (Request) It's all good, it's bigger, it's not good, it's good.*/
export function parseStreamAfter(after: string | null, lastEventId: string | null): Checked<Seq> {
  const fromQuery = cursorOf(after, 'after');
  if (!fromQuery.ok) return fromQuery;
  const fromHeader = cursorOf(lastEventId, 'Last-Event-ID');
  if (!fromHeader.ok) return fromHeader;
  return { ok: true, value: Math.max(fromQuery.value, fromHeader.value) };
}

/** 08 Section 8.5, 8.6 (Presentation)H-13; X0-06 It's...E1 The first time the phone was sent to the service, the first time the phone was sent to the service, was not checked on the real phone: the service defaulted to provide the transfer and preheat byte.
 *  Preheat change when not established 2048,I can't do it. ['poll']. */
export const DEFAULT_STREAM_TRANSPORTS: readonly StreamTransport[] = Object.freeze(['sse', 'poll']);
export const DEFAULT_STREAM_PRIME_BYTES = 0;

/** 08 Section 8.5 "Select Which": auto Mode Recognition sse Buffered 5 seconds to seize hello is the number of documents; "Stands at the same time" document is not counted,
 * tentatively 3 consecutive heartbeats, each of which arrives less than 250 milliseconds (normally one second).*/
export const SSE_FALLBACK = Object.freeze({ helloTimeoutMs: 5000, burstHeartbeats: 3, burstGapMs: 250 });

/** Section 5.3: Pushing of the maximum number of flow bars, gateway- Yes.X0-06 Article 4 E2 To turn on the same cell phone three tabs in one stream, each of which is in conflict with two devices.*/
export const STREAM_LIMITS = Object.freeze({ perDesktopSession: 3, perDevice: 2, perAddress: 6 });
