// 启动时（以及你在设置里点“重新读取”时）取一次登录 shell 的环境、拍一次 shell 设置的快照（06 第 3.4 节）。
// 两件事都经沙箱启动器按默认档策略运行、不联网、10 秒超时；这里不碰启动器，只认一个 ProbeRunner，
// 由装配处接到启动器上（P1-20），测试里换成替身。失败或超时都不是错误：环境只用本机服务自己的，命令不加快照那一句，由调用方提示一次。
import { mkdir, writeFile } from 'node:fs/promises';
import type { PlatformManifest } from '@product/protocol';
import { parseEnvProbe } from './output.js';
import type { ShellSnapshotLocation } from './scratch.js';

export const PROBE_TIMEOUT_MS = 10_000;

export interface ProbeRequest { program: string; args: string[]; env: Record<string, string>; timeoutMs: number }
export interface ProbeResult { ok: boolean; stdout: Uint8Array }
export interface ProbeRunner { run(request: ProbeRequest): Promise<ProbeResult> }

const decoder = new TextDecoder();

/** 登录 shell 的环境；取不到（失败、超时、什么也没输出）返回 undefined。 */
export async function probeLoginEnvironment(
  runner: ProbeRunner, shell: PlatformManifest['shell'], env: Record<string, string>,
): Promise<Map<string, string> | undefined> {
  if (shell.envProbeArgs.length === 0) return undefined;
  const result = await runner.run({ program: shell.program, args: shell.envProbeArgs, env, timeoutMs: PROBE_TIMEOUT_MS });
  if (!result.ok) return undefined;
  const parsed = parseEnvProbe(decoder.decode(result.stdout));
  return parsed.size === 0 ? undefined : parsed;
}

/** 拍快照写进 location.file，返回文件路径；这个系统不拍（snapshotArgs 为空）、拍不出来返回 undefined。 */
export async function captureShellSnapshot(
  runner: ProbeRunner, shell: PlatformManifest['shell'], env: Record<string, string>, location: ShellSnapshotLocation,
): Promise<string | undefined> {
  if (shell.snapshotArgs.length === 0) return undefined;
  const result = await runner.run({ program: shell.program, args: shell.snapshotArgs, env, timeoutMs: PROBE_TIMEOUT_MS });
  if (!result.ok || result.stdout.length === 0) return undefined;
  await mkdir(location.dir, { recursive: true, mode: 0o700 });
  await writeFile(location.file, result.stdout, { mode: 0o600 });
  return location.file;
}
