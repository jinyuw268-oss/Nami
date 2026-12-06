// Electron 的熔断位（11 第 9.6 节、10 的 D-17）：用 @electron/fuses 改，改完读回逐位核对，只改要求的位，其余保持 Electron 原样。
// 熔断位写在 Electron Framework 的二进制里，所以必须在签名之前改；改完签名才会盖住新内容（签名阶段不用 resetAdHocDarwinSignature）。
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
    // 预期失败：文件不在，或里面没有熔断位的标记（不是 Electron 的框架二进制）。
    return { ok: false, reason: `读不了 ${binary} 的熔断位：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function readFuseStates(binary: string): Promise<FuseReadResult> {
  const read = await readWire(binary);
  return read.ok ? { ok: true, states: read.wire.states } : read;
}

// 逐位比较：wanted 里没列的位不比。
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
  // Electron 只在末尾追加新熔断位；个数和 @electron/fuses 认得的对不上，说明换了 Electron 版本，先核对再改。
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
    // 预期失败：@electron/fuses 写不进去（文件只读等），原因交给调用方。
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
