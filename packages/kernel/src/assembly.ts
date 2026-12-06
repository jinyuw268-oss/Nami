// 装配清单（02 第 7.1、7.3 节）：<数据目录>/assembly.json，或 --assembly 指定的只读清单。只有内核写它：临时文件、落盘、改名替换。
// assemblyHash：对解析后的 Assembly 对象取 protocol 的 canonicalJson（RFC 8785），UTF-8 字节的 SHA-256，64 位小写十六进制。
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

/** 原子写：同目录的临时文件写好、落盘，再改名替换；文件只给当前用户。 */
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

/** 每个位置的担任者：清单写了的用清单的，没写的用默认担任者；担任者必须在生产清单里（02 第 7.3 节第 3 行）。 */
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
