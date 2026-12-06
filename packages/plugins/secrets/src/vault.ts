// Internal key library (03 Section 9.3, 9.4): Encrypted files vault.json Add a swapable primary key source. Values are only in memory, timed use Call back.
// No matter who can make the call: it's the contractual level.SecretStore, SecretRedactor and check:access About what.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Clock } from '@product/contracts';
import type { KeySource, RandomBytes } from './master-key.js';
import { MIN_MATCH_LENGTH } from './matcher.js';
import { IV_BYTES, fingerprint, masterKeyIdOf, openEntry, sealEntry } from './seal.js';
import { atomicWrite, ensurePrivateDir, loosePermissions, parseVaultFile, serializeVaultFile, type VaultFile } from './vault-file.js';

export const DEVICE_PREFIX = 'gateway.device.';
const SALT_BYTES = 16;

export interface VaultOptions {
  dir: string;               // <Data Catalogue > /secrets
  source: KeySource;
  randomBytes: RandomBytes;
  clock: Pick<Clock, 'now'>;
}

export interface VaultHealth {
  usable: boolean;
  masterKeySource: KeySource['kind'];
  protectedByOs: boolean;
  problem?: string;
}

interface Unlocked { key: Uint8Array; salt: Uint8Array; values: Map<string, { value: string; setAt: number }> }

export class Vault {
  private chain: Promise<unknown> = Promise.resolve();
  private readonly options: VaultOptions;
  private state: Unlocked | { key?: undefined; locked?: string };

  private constructor(options: VaultOptions, state: Unlocked | { key?: undefined; locked?: string }) {
    this.options = options;
    this.state = state;
  }

  private get file(): string {
    return path.join(this.options.dir, 'vault.json');
  }

  /** Unable to open (main key source or file unread) is "unable" and does not put aside: the key library is in its usual position and dissensitization is only in mode (10 Section 4.4 rule 7).*/
  static async open(options: VaultOptions): Promise<Vault> {
    try {
      return await Vault.load(options);
    } catch (error) {
      // Expected failure: key string or file unopenable (system call)Error I'm sorry.usable=false And the cause of it, so that service does not come to pass; and the other throws out as usual.
      if (!(error instanceof Error)) throw error;
      return new Vault(options, { locked: `主密钥或密钥文件读不出来：${error.message}` });
    }
  }

  private static async load(options: VaultOptions): Promise<Vault> {
    const file = path.join(options.dir, 'vault.json');
    const loaded = await options.source.load();
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    if (text === undefined) {
      // env The source cannot generate the primary key, the library cannot be used when the environment variable is absent.health To report; source first set It's a time to create.
      const state = loaded instanceof Uint8Array ? { key: loaded, salt: new Uint8Array(0), values: new Map() }
        : options.source.kind === 'env' ? { locked: `主密钥不可用：${loaded.unavailable}` } : {};
      return new Vault(options, state);
    }
    const parsed = parseVaultFile(text);
    if (!parsed.ok) return new Vault(options, { locked: 'vault.json 格式不对' });
    if (!(loaded instanceof Uint8Array)) return new Vault(options, { locked: `主密钥丢失：${loaded.unavailable}` });
    if (masterKeyIdOf(loaded) !== parsed.value.masterKeyId) return new Vault(options, { locked: '主密钥与 vault.json 不配' });
    const values = new Map<string, { value: string; setAt: number }>();
    for (const [slot, entry] of Object.entries(parsed.value.entries)) {
      const opened = openEntry(loaded, slot, entry);
      if (!opened.ok) return new Vault(options, { locked: '有条目解不开' });
      values.set(slot, { value: opened.value, setAt: entry.setAt });
    }
    return new Vault(options, { key: loaded, salt: new Uint8Array(Buffer.from(parsed.value.salt, 'base64')), values });
  }

  health(): VaultHealth {
    const base = { masterKeySource: this.options.source.kind, protectedByOs: false };
    if ('locked' in this.state && this.state.locked !== undefined) return { usable: false, ...base, problem: this.state.locked };
    const problems: string[] = [];
    const dir = this.options.dir;
    const loose = loosePermissions([dir, this.file, path.join(dir, 'master.key')]);
    if (loose.length > 0) problems.push(`这些文件别人也能访问：${loose.map((p) => path.basename(p)).join('、')}`);
    const short = this.targets(true).filter((t) => t.value.length < MIN_MATCH_LENGTH).map((t) => t.slot);
    if (short.length > 0) problems.push(`密钥太短，无法检测泄漏：${short.join('、')}`);
    return problems.length === 0 ? { usable: true, ...base } : { usable: true, ...base, problem: problems.join('；') };
  }

  /** Generate new primary key and new file when the main key is not available and old entries are discarded; env The source doesn't produce.*/
  set(slot: string, value: string): Promise<{ fingerprint: string } | { unavailable: string }> {
    return this.serial(async () => {
      let state = this.state;
      if (state.key === undefined || state.salt.length === 0) {
        if (state.key === undefined && this.options.source.kind === 'env') return { unavailable: '环境变量来源的主密钥不可用' };
        const key = state.key ?? await this.options.source.create();
        state = { key, salt: this.options.randomBytes(SALT_BYTES), values: state.key === undefined ? new Map() : state.values };
      }
      const values = new Map(state.values);
      values.set(slot, { value, setAt: this.options.clock.now() });
      this.write({ ...state, values });
      this.state = { ...state, values };
      return { fingerprint: fingerprint(state.salt, value) };
    });
  }

  remove(slot: string): Promise<boolean> {
    return this.serial(() => {
      const state = this.state;
      if (state.key === undefined || !state.values.has(slot)) return Promise.resolve(false);
      const values = new Map(state.values);
      values.delete(slot);
      this.write({ ...state, values });
      this.state = { ...state, values };
      return Promise.resolve(true);
    });
  }

  status(prefix = ''): { slot: string; setAt: number; fingerprint: string }[] {
    const state = this.state;
    if (state.key === undefined) return [];
    return [...state.values].filter(([slot]) => slot.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([slot, { value, setAt }]) => ({ slot, setAt, fingerprint: fingerprint(state.salt, value) }));
  }

  /** Metadata for a key; nothing undefined. */
  entry(slot: string): { setAt: number; fingerprint: string } | undefined {
    const state = this.state;
    const found = state.key === undefined ? undefined : state.values.get(slot);
    return state.key === undefined || found === undefined ? undefined : { setAt: found.setAt, fingerprint: fingerprint(state.salt, found.value) };
  }

  async use<T>(slot: string, fn: (value: string) => Promise<T>): Promise<T | { missing: true }> {
    const entry = this.state.key === undefined ? undefined : this.state.values.get(slot);
    return entry === undefined ? { missing: true } : fn(entry.value);
  }

  /** Compare all devices with their tokens, not ending earlier; different lengths SHA-256- More.*/
  findByDigest(prefix: typeof DEVICE_PREFIX, digest: string): string | null {
    const state = this.state;
    if (state.key === undefined) return null;
    const wanted = createHash('sha256').update(digest, 'utf8').digest();
    let hit: string | null = null;
    for (const [slot, { value }] of state.values) {
      if (!slot.startsWith(prefix)) continue;
      const same = timingSafeEqual(createHash('sha256').update(value, 'utf8').digest(), wanted);
      if (same && hit === null) hit = slot;
    }
    return hit;
  }

  /** Target given to matchr: Device tokens not involved; includeShort Just give it to me.health List too short.*/
  targets(includeShort = false): { slot: string; value: string }[] {
    const state = this.state;
    if (state.key === undefined) return [];
    return [...state.values].filter(([slot, { value }]) => !slot.startsWith(DEVICE_PREFIX) && (includeShort || value.length >= MIN_MATCH_LENGTH))
      .map(([slot, { value }]) => ({ slot, value }));
  }

  private write(state: Unlocked): void {
    const entries: VaultFile['entries'] = {};
    for (const [slot, { value, setAt }] of state.values) {
      entries[slot] = { ...sealEntry(state.key, slot, value, this.options.randomBytes(IV_BYTES)), setAt };
    }
    const file: VaultFile = { v: 1, masterKeyId: masterKeyIdOf(state.key), salt: Buffer.from(state.salt).toString('base64'), entries };
    ensurePrivateDir(this.options.dir);
    atomicWrite(this.file, Buffer.from(serializeVaultFile(file), 'utf8'));
  }

  /** Write one after the other; the previous failure does not block the latter, the failure itself is returned Promise Give it to the caller.*/
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task);
    this.chain = Promise.allSettled([run]);
    return run;
  }
}
