// Electron Melting breakpoint (11 § 9.6, 10)D-17: With @electron/fuses Change, read-and-read back to check, only to the requested position, and the rest to remain Electron As it is.
// The melting bit is written in Electron Framework, so it has to be changed before signing; the signature will cover the new content only after the signature phase (no signature phase)resetAdHocDarwinSignature).
import { FuseState, FuseV1Options, FuseVersion, flipFuses, getCurrentFuseWire, pathToFuseFile } from '@electron/fuses';

export type FuseStateName = 'enabled' | 'disabled' | 'removed' | 'inherit' | `0x${string}`;
export type FuseStates = Record<string, FuseStateName>;
export interface FuseMismatch { name: string; expected: 'enabled' | 'disabled'; actual: FuseStateName | 'missing' }
export type FuseReadResult = { ok: true; states: FuseStates } | { ok: false; reason: string };
export type FuseApplyResult = { ok: true; before: FuseStates; after: FuseStates } | { ok: false; reason: string };

const NAMES: readonly string[] = Object.keys(FuseV1Options).filter((key) => Number.isNaN(Number(key)));

export function frameworkBinary(appPath: string): string {
  return pathToFuseFile(appPath);
}

function describe(byte: number): FuseStateName {
  if (byte === FuseState.ENABLE) return 'enabled';
  if (byte === FuseState.DISABLE) return 'disabled';
  if (byte === FuseState.REMOVED) return 'removed';
  if (byte === FuseState.INHERIT) return 'inherit';
  return `0x${byte.toString(16)}`;
}

interface Wire { version: string; states: FuseStates }

async function readWire(binary: string): Promise<{ ok: true; wire: Wire } | { ok: false; reason: string }> {
  try {
    const current = await getCurrentFuseWire(binary);
    const states: FuseStates = {};
    for (const [key, byte] of Object.entries(current)) {
      if (key === 'version' || typeof byte !== 'number') continue;
      states[NAMES[Number(key)] ?? `unknown${key}`] = describe(byte);
    }
    return { ok: true, wire: { version: current.version, states } };
  } catch (error) {
    // Expected failure: absence of file or absence of sign of melting position (no)Electron Frame Binary).
    return { ok: false, reason: `读不了 ${binary} 的熔断位：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function readFuseStates(binary: string): Promise<FuseReadResult> {
  const read = await readWire(binary);
  return read.ok ? { ok: true, states: read.wire.states } : read;
}

// In place by place: wanted It's not like it's in the same place.
export function fuseMismatches(actual: FuseStates, wanted: Readonly<Record<string, boolean>>): FuseMismatch[] {
  return Object.entries(wanted).flatMap(([name, value]) => {
    const expected = value ? 'enabled' : 'disabled';
    const state = actual[name] ?? 'missing';
    return state === expected ? [] : [{ name, expected, actual: state } satisfies FuseMismatch];
  });
}

export async function applyFuses(binary: string, wanted: Readonly<Record<string, boolean>>): Promise<FuseApplyResult> {
  const read = await readWire(binary);
  if (!read.ok) return read;
  const { version, states: before } = read.wire;
  if (version !== FuseVersion.V1) return { ok: false, reason: `熔断位格式版本是 ${version}，这里只认 ${FuseVersion.V1}；更新 @electron/fuses 与 bundle.json` };
  const length = Object.keys(before).length;
  // Electron Add new melting breakes only at the end; numbers and @electron/fuses I don't know you right. It's changed.Electron Version, check and change.
  if (length !== NAMES.length) return { ok: false, reason: `这份 Electron 有 ${length} 个熔断位，@electron/fuses 认 ${NAMES.length} 个；换 Electron 版本时先核对熔断位的顺序与取值` };
  const config: Partial<Record<FuseV1Options, boolean>> = {};
  for (const [name, value] of Object.entries(wanted)) {
    const index = NAMES.indexOf(name);
    if (index < 0) return { ok: false, reason: `不认识的熔断位 ${name}` };
    if (before[name] === 'removed') return { ok: false, reason: `熔断位 ${name} 在这份 Electron 里已移除，改它没有作用` };
    config[index as FuseV1Options] = value;
  }
  try {
    await flipFuses(binary, { version: FuseVersion.V1, ...config });
  } catch (error) {
    // Expected failure: @electron/fuses Can't write it. Just give it to the caller.
    return { ok: false, reason: `改熔断位失败：${error instanceof Error ? error.message : String(error)}` };
  }
  const readBack = await readWire(binary);
  if (!readBack.ok) return readBack;
  const after = readBack.wire.states;
  const wrong = fuseMismatches(after, wanted);
  if (wrong.length > 0) return { ok: false, reason: `熔断位写后读回不符：${JSON.stringify(wrong)}` };
  const touched = NAMES.filter((name) => !(name in wanted) && after[name] !== before[name]);
  if (touched.length > 0) return { ok: false, reason: `没要求改的熔断位变了：${touched.join('、')}` };
  return { ok: true, before, after };
}
