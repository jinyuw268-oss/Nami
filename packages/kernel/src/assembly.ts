// Packing list (02 Section 7.1, 7.3): <Data Catalogue>/assembly.json- Or--assembly The list of specified read-only names. Only kernels write it: temporary files, drops, changes of name.
// assemblyHash: After the analysis Assembly Object Pick protocol It's...canonicalJson (RFC 8785), UTF-8 Bytes SHA-256 64-bit lowercase hexadecimal.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Assembly, Clock, InstalledPlugin } from '@product/contracts';
import {
  array, boolean, canonicalJson, capabilityId, epochMs, grantedCapability, integer, json, literal, named, object, oneOf, optional, parseJson,
  pluginId, record, sha256Hex, slotId, string, type PluginId, type Schema, type SlotId,
} from '@product/protocol';
import { SLOT_ORDER, SLOT_SPECS } from './registry.js';

export const ASSEMBLY_FILE = 'assembly.json';

const nonEmpty = string({ minLength: 1 });

const installedPlugin: Schema<InstalledPlugin> = named('InstalledPlugin', object({
  version: nonEmpty, packageDigest: sha256Hex, manifestHash: sha256Hex, trust: oneOf(['third_party', 'trusted']), enabled: boolean(),
  granted: array(grantedCapability), declinedOptional: array(object({ cap: capabilityId, at: epochMs })), settings: record(json()),
  source: object({ kind: oneOf(['folder', 'tgz']), name: nonEmpty }), installedAt: epochMs,
}));

export const assemblySchema: Schema<Assembly> = named('Assembly', object({
  format: literal(1),
  revision: integer({ min: 0 }),
  updatedAt: epochMs,
  slots: record(pluginId, { key: slotId }),
  slotConfig: optional(record(record(json()), { key: slotId })),
  plugins: record(installedPlugin, { key: pluginId }),
}));

export function assemblyHash(assembly: Assembly): string {
  const text = canonicalJson(assembly);
  if (!text.ok) throw new Error(`装配清单写不成规范化 JSON：${text.issues.map((i) => `${i.path} ${i.message}`).join('；')}`);
  return createHash('sha256').update(text.value, 'utf8').digest('hex');
}

export type AssemblyLoad =
  | { ok: true; assembly: Assembly; hash: string; source: 'data_dir' | 'cli'; created: boolean; path: string }
  | { ok: false; kind: 'unreadable' | 'invalid'; path: string; problems: string[] };

export interface LoadAssemblyOptions { dataDir: string; cliPath?: string; clock: Clock }

/** Atomic writing: temporary files written in the same directory, set down the disc and changed the name; the file is only for current users.*/
export function writeAssemblyFile(file: string, assembly: Assembly): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, `${JSON.stringify(assembly, null, 2)}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

function readText(file: string): { ok: true; text: string } | { ok: false; problem: string } {
  try {
    return { ok: true, text: fs.readFileSync(file, 'utf8') };
  } catch (error) {
    return { ok: false, problem: error instanceof Error ? error.message : String(error) };
  }
}

export function loadAssembly(opts: LoadAssemblyOptions): AssemblyLoad {
  const source = opts.cliPath === undefined ? 'data_dir' : 'cli';
  const file = opts.cliPath ?? path.join(opts.dataDir, ASSEMBLY_FILE);
  if (source === 'data_dir' && !fs.existsSync(file)) {
    const assembly: Assembly = { format: 1, revision: 1, updatedAt: opts.clock.now(), slots: {}, plugins: {} };
    writeAssemblyFile(file, assembly);
    return { ok: true, assembly, hash: assemblyHash(assembly), source, created: true, path: file };
  }
  const read = readText(file);
  if (!read.ok) return { ok: false, kind: 'unreadable', path: file, problems: [read.problem] };
  const parsed = parseJson(read.text, assemblySchema);
  if (!parsed.ok) return { ok: false, kind: 'invalid', path: file, problems: parsed.issues.map((i) => `${i.path === '' ? '（根）' : i.path}：${i.message}`) };
  return { ok: true, assembly: parsed.value, hash: assemblyHash(parsed.value), source, created: false, path: file };
}

export type ResolvedSlots = { ok: true; slots: Record<SlotId, PluginId> } | { ok: false; problems: string[] };

/** Holder of each location: Listed, not written, by default; holder must be on the production list (02 Section 7.3 Line 3).*/
export function resolveSlots(assembly: Pick<Assembly, 'slots'>, available: ReadonlySet<string>): ResolvedSlots {
  const problems: string[] = [];
  for (const slot of SLOT_ORDER) {
    const chosen = assembly.slots[slot];
    if (chosen !== undefined && !available.has(chosen)) problems.push(`位置 ${slot}（${SLOT_SPECS[slot].title}）指定的担任者 ${chosen} 不在生产清单里`);
  }
  if (problems.length > 0) return { ok: false, problems };
  const pick = (slot: SlotId): PluginId => assembly.slots[slot] ?? SLOT_SPECS[slot].defaultProvider;
  return {
    ok: true,
    slots: {
      journal: pick('journal'), secrets: pick('secrets'), policy: pick('policy'), sandbox: pick('sandbox'),
      models: pick('models'), runtime: pick('runtime'), orchestrator: pick('orchestrator'), gateway: pick('gateway'),
    },
  };
}
