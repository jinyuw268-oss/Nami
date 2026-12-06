// Fake host(08 Section 6.6 2 methods): note each time command, query Called by name to predefined response; event gone testkit..the memory execution record.
import type { Clock } from '@product/contracts';
import type { ComponentsReport, EventDraft, EventEnvelope, JsonValue, Seq } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import {
  DesktopAuth, Dispatcher, IdempotencyTable, loopbackHosts, RateLimiter, type ApiRequest, type CommandOutcome, type GatewayHost, type HostOutcome, type UserActor,
  type Pages,
} from '../src/index.js';
import { SettingsWriter, type SettingsJournal } from '../src/http/settings.js';
import { UserTextGuard, type UserTextDeps } from '../src/http/user-text.js';
import { countingRandom, FakeDevices, Recorder } from './support.js';

export interface HostCall { kind: 'query' | 'command'; name: string; params: Record<string, JsonValue>; actor: UserActor }

const DRAFT: EventDraft = { type: 'task.created', provenance: 'observed', actor: { kind: 'user' }, scope: {}, data: {} };

export class FakeHost implements GatewayHost {
  readonly calls: HostCall[] = [];
  readonly queries = new Map<string, HostOutcome<JsonValue>>();
  readonly commands = new Map<string, HostOutcome<CommandOutcome>>();
  readonly journal: MemoryJournal;
  #subscribed = 0;
  report: ComponentsReport = { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } };

  async query(name: string, params: Record<string, JsonValue>, actor: UserActor): Promise<HostOutcome<JsonValue>> {
    this.calls.push({ kind: 'query', name, params, actor });
    return this.queries.get(name) ?? { ok: true, value: { name } };
  }

  async command(name: string, params: Record<string, JsonValue>, actor: UserActor): Promise<HostOutcome<CommandOutcome>> {
    this.calls.push({ kind: 'command', name, params, actor });
    return this.commands.get(name) ?? { ok: true, value: { status: 'applied', seq: 7, events: [7] } };
  }

  constructor(clock: Clock = new FakeClock()) {
    this.journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 11, clock }) });
  }

  head(): Seq {
    return this.journal.head();
  }

  subscribe(afterSeq: Seq, sink: (event: EventEnvelope) => void): () => void {
    const off = this.journal.subscribe(afterSeq, sink);
    let active = true;
    this.#subscribed += 1;
    return () => {
      if (!active) return;
      active = false;
      this.#subscribed -= 1;
      off();
    };
  }

  /** Write count events and wait for them to come to a close; push the subscriber to another round (clock.advance (0)). */
  async append(count: number): Promise<void> {
    await this.journal.append(Array.from({ length: count }, () => DRAFT));
  }

  subscribers(): number {
    return this.#subscribed;
  }

  components(): ComponentsReport {
    return this.report;
  }
}

export const PORT = 4100;

export interface DispatchHarness { dispatcher: Dispatcher; host: FakeHost; auth: DesktopAuth; clock: FakeClock; devices: FakeDevices; recorder: Recorder; userText?: UserTextGuard }

export function dispatchHarness(opts: { pages?: Pages; secrets?: UserTextDeps['secrets']; settings?: SettingsJournal } = {}): DispatchHarness {
  const clock = new FakeClock();
  const recorder = new Recorder();
  const devices = new FakeDevices();
  const host = new FakeHost(clock);
  const auth = new DesktopAuth({ clock, random: countingRandom(), ids: new SeededIds({ seed: 3, clock }), record: recorder, devices });
  const userText = opts.secrets === undefined ? undefined : new UserTextGuard({ secrets: opts.secrets, clock, record: recorder });
  let errors = 0;
  const dispatcher = new Dispatcher({
    clock, auth, host, limiter: new RateLimiter(), idempotency: new IdempotencyTable(clock),
    hosts: (listener) => (listener === 'loopback' ? loopbackHosts(PORT) : [`192.168.1.10:4200`]),
    errorId: () => `err-${(errors += 1)}`,
    ...(opts.pages === undefined ? {} : { pages: opts.pages }),
    ...(userText === undefined ? {} : { userText }),
    ...(opts.settings === undefined ? {} : { settings: new SettingsWriter(opts.settings) }),
    blobs: host.journal.blobs,
  });
  return { dispatcher, host, auth, clock, devices, recorder, ...(userText === undefined ? {} : { userText }) };
}

/** Request on the loop; headers The key is in lowercase.*/
export function request(method: string, url: string, headers: Record<string, string> = {}, body?: JsonValue): ApiRequest {
  const conn = { listener: 'loopback' as const, remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: headers['host'] ?? `127.0.0.1:${PORT}`, ...(headers['origin'] === undefined ? {} : { origin: headers['origin'] }) };
  const withType = body === undefined ? headers : { 'content-type': 'application/json', ...headers };
  return body === undefined ? { method, url, headers: withType, conn } : { method, url, headers: withType, conn, body: new TextEncoder().encode(JSON.stringify(body)) };
}
