// gateway 测试共用：假时钟、按种子的标识、按计数给字节的“安全随机数”（只给测试）、记下事件草稿的记录器。
import type { AuthFailure, ConnContext, Logger, LogLevel, Principal } from '@product/contracts';
import type { EventDraft, JsonValue } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import { DesktopAuth, type DeviceTokens, type SecureRandom } from '../src/index.js';

export const LOOPBACK: ConnContext = { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: '127.0.0.1:4100' };
export const LAN: ConnContext = { listener: 'lan_plain', remoteAddr: '192.168.1.20', localAddr: '192.168.1.10', host: '192.168.1.10:4200' };

/** 每次给出的字节都不同：第 n 次全是 n。 */
export function countingRandom(): SecureRandom {
  let next = 0;
  return {
    bytes: (length) => {
      next += 1;
      return new Uint8Array(length).fill(next % 256);
    },
  };
}

export class Recorder {
  readonly drafts: EventDraft[] = [];

  record(draft: EventDraft): void {
    this.drafts.push(draft);
  }

  types(): string[] {
    return this.drafts.map((draft) => draft.type);
  }
}

/** 设备令牌：按摘要登记好的几台；没登记的算 invalid。 */
export class FakeDevices implements DeviceTokens {
  readonly known = new Map<string, Principal | AuthFailure>();

  verify(digest: string): Principal | AuthFailure {
    return this.known.get(digest) ?? { fail: 'invalid' };
  }
}

export interface AuthHarness { auth: DesktopAuth; clock: FakeClock; recorder: Recorder; devices: FakeDevices }

export function authHarness(): AuthHarness {
  const clock = new FakeClock();
  const recorder = new Recorder();
  const devices = new FakeDevices();
  const auth = new DesktopAuth({ clock, random: countingRandom(), ids: new SeededIds({ seed: 7, clock }), record: recorder, devices });
  return { auth, clock, recorder, devices };
}

/** 记下日志行（Logger 的形状在 contracts，02 第 5.4 节）。 */
export class MemoryLog implements Logger {
  readonly lines: { level: LogLevel; msg: string; fields?: Readonly<Record<string, JsonValue>> }[] = [];
  debug(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('debug', msg, fields); }
  info(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('info', msg, fields); }
  warn(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('warn', msg, fields); }
  error(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('error', msg, fields); }

  #add(level: LogLevel, msg: string, fields: Readonly<Record<string, JsonValue>> | undefined): void {
    this.lines.push(fields === undefined ? { level, msg } : { level, msg, fields });
  }
}
