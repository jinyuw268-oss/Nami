// secrets Positioned: One object achieved simultaneously SecretStore (03 Section 9.3) and SecretRedactor (10 Section 4.4), Architect 2026-1112
// Write Event secret.set, secret.removed (never value); who can change which way to check:access No, no, no, no, no, no.
import path from 'node:path';
import type { Clock, Journal, MasterKeySourceKind, RedactStream, Redacted, SecretHit, SecretRedactor, SecretStore } from '@product/contracts';
import {
  secretSlot, type ActorRef, type EpochMs, type JsonValue, type PluginId, type RedactionOutlet, type SecretSlot,
} from '@product/protocol';
import { SecretMatcher, type Hit } from './matcher.js';
import { localFileSource, type KeySource } from './master-key.js';
import { DEVICE_PREFIX, Vault } from './vault.js';

export interface SecretsOptions {
  dataDir: string;                                   // data directory root;key files in <dataDir>/secrets
  journal: Pick<Journal, 'append'>;
  clock: Clock;
  /** and PluginContext.secureRandom same shape;that field enters contracts Then it's passed directly through the plug-in entrance.*/
  secureRandom: { bytes(n: number): Uint8Array };
  /** It's the first edition.local_file (03 Section 9.2, Article 1). 12*/
  source?: KeySource;
}

function toSlot(value: string): SecretSlot {
  const checked = secretSlot.check(value);
  if (!checked.ok) throw new Error(`不是 03 第 9.3 节写法的密钥位：${checked.issues.map((i) => i.message).join('；')}`);
  return checked.value;
}

function toHit(hit: Hit): SecretHit {
  const { slot, ...rest } = hit;
  return slot === undefined ? rest : { ...rest, slot: toSlot(slot) };
}

class Secrets implements SecretStore, SecretRedactor {
  readonly #vault: Vault;
  readonly #journal: Pick<Journal, 'append'>;
  #revision = 1;
  #matcher: SecretMatcher;

  constructor(vault: Vault, journal: Pick<Journal, 'append'>) {
    this.#vault = vault;
    this.#journal = journal;
    this.#matcher = new SecretMatcher(vault.targets());
  }

  // ---- SecretStore ----

  /** Write in the key library, write in the event: The event is recorded as a change that has occurred (tentative).*/
  async set(slot: SecretSlot, value: string, actor: ActorRef): Promise<{ fingerprint: string }> {
    toSlot(slot);
    const result = await this.#vault.set(slot, value);
    if ('unavailable' in result) throw new Error(`密钥库无法解锁：${result.unavailable}`);
    const setAt = this.#vault.entry(slot)?.setAt ?? 0;
    this.#changed();
    await this.#journal.append([{ type: 'secret.set', provenance: 'observed', actor, scope: {}, data: { slot, fingerprint: result.fingerprint, setAt } }]);
    return result;
  }

  /** Nothing without this key, nothing about the event; secret.removed It's...fingerprint, setAt It's the one that was deleted.*/
  async remove(slot: SecretSlot, actor: ActorRef): Promise<void> {
    toSlot(slot);
    const before = this.#vault.entry(slot);
    if (before === undefined || !(await this.#vault.remove(slot))) return;
    this.#changed();
    await this.#journal.append([{ type: 'secret.removed', provenance: 'observed', actor, scope: {}, data: { slot, ...before } }]);
  }

  status(prefix?: string): Promise<{ slot: SecretSlot; setAt: EpochMs; fingerprint: string }[]> {
    return Promise.resolve(this.#vault.status(prefix).map((s) => ({ ...s, slot: toSlot(s.slot) })));
  }

  use<T>(slot: SecretSlot, fn: (value: string) => Promise<T>): Promise<T | { missing: true }> {
    return this.#vault.use(slot, fn);
  }

  findByDigest(prefix: 'gateway.device.', digest: string): Promise<SecretSlot | null> {
    const hit = this.#vault.findByDigest(prefix, digest);
    return Promise.resolve(hit === null ? null : toSlot(hit));
  }

  async readPluginSecret(pluginId: PluginId, name: string): Promise<string | null> {
    const slot = `ext.${pluginId}/${name}`;
    if (!secretSlot.check(slot).ok || slot.startsWith(DEVICE_PREFIX)) return null;
    const got = await this.#vault.use(slot, (value) => Promise.resolve(value));
    return typeof got === 'string' ? got : null;
  }

  scanner(): { find(text: string): SecretSlot[] } {
    return {
      find: (text) => [...new Set(this.#matcher.find(text).flatMap((h) => (h.slot === undefined ? [] : [toSlot(h.slot)])))],
    };
  }

  health(): { usable: boolean; masterKeySource: MasterKeySourceKind; protectedByOs: boolean; problem?: string } {
    return this.#vault.health();
  }

  // ---- SecretRedactor ----

  /** Counting only (10 Section 4.4 rule 6).*/
  get version(): string {
    return String(this.#revision);
  }

  check(text: string): SecretHit[] {
    return this.#matcher.find(text).map(toHit);
  }

  redact(text: string, _outlet: RedactionOutlet): Redacted<string> {
    const { value, hits } = this.#matcher.redact(text);
    return { value, hits: hits.map(toHit) };
  }

  redactJson(value: JsonValue, outlet: RedactionOutlet): Redacted<JsonValue> {
    const hits: SecretHit[] = [];
    const text = (s: string): string => {
      const out = this.redact(s, outlet);
      hits.push(...out.hits);
      return out.value;
    };
    const walk = (v: JsonValue): JsonValue => {
      if (typeof v === 'string') return text(v);
      if (Array.isArray(v)) return v.map(walk);
      if (v === null || typeof v !== 'object') return v;
      const out: Record<string, JsonValue> = {};
      for (const [k, item] of Object.entries(v)) out[text(k)] = walk(item);
      return out;
    };
    return { value: walk(value), hits };
  }

  stream(_outlet: RedactionOutlet): RedactStream {
    const inner = this.#matcher.stream();
    return {
      push: (chunk) => inner.push(chunk),
      flush: () => inner.flush(),
      get hits() {
        return inner.hits.map(toHit);
      },
    };
  }

  #changed(): void {
    this.#revision += 1;
    this.#matcher = new SecretMatcher(this.#vault.targets());
  }
}

/** Open <dataDir>/secrets The key library below. The processing of each export (rejection, replacement) by the caller by outlet It was decided that there would always be only reporting or replacement here.*/
export async function createSecrets(opts: SecretsOptions): Promise<SecretStore & SecretRedactor> {
  const dir = path.join(opts.dataDir, 'secrets');
  const randomBytes = (n: number): Uint8Array => opts.secureRandom.bytes(n);
  const vault = await Vault.open({ dir, source: opts.source ?? localFileSource(dir, randomBytes), randomBytes, clock: opts.clock });
  return new Secrets(vault, opts.journal);
}
