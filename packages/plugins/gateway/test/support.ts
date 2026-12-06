// gateway Test shared: false clocks, by the identification of the torrent, by the number of bytes "safe random" (for testing only), record the recorder of the draft event.
import type { AuthFailure, ConnContext, Logger, LogLevel, Principal } from '@product/contracts';
import type { EventDraft, JsonValue } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import { DesktopAuth, type DeviceTokens, type SecureRandom } from '../src/index.js';

export const LOOPBACK: ConnContext = { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: '127.0.0.1:4100' };
export const LAN: ConnContext = { listener: 'lan_plain', remoteAddr: '192.168.1.20', localAddr: '192.168.1.10', host: '192.168.1.10:4200' };

/** Each byte given is different: No.n Every time.n. */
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

/** Device tokens: registrations by abstract; non-registration count invalid. */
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

/** Log Line (Log Line)Logger The shape of the contracts,02 I'm sorry 5.4 Section). */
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
