// Take login once on startup (and when you set the in-point "reread")shell The environment. Take one shot.shell Snippets set (06 Section 3.4).
// Both things are run through the Sandbox Launcher's default slot policy, unconnected, 10 seconds out; here, no trigger, only one.ProbeRunner,
// Access to starter by assembly (P1-20 The test is replaced by a double. Failure or timeout is not wrong: the environment is only used to serve itself, the order is not to speed up the line, and the caller is to give it a hint.
import { mkdir, writeFile } from 'node:fs/promises';
import type { PlatformManifest } from '@product/protocol';
import { parseEnvProbe } from './output.js';
import type { ShellSnapshotLocation } from './scratch.js';

export const PROBE_TIMEOUT_MS = 10_000;

export interface ProbeRequest { program: string; args: string[]; env: Record<string, string>; timeoutMs: number }
export interface ProbeResult { ok: boolean; stdout: Uint8Array }
export interface ProbeRunner { run(request: ProbeRequest): Promise<ProbeResult> }

const decoder = new TextDecoder();

/** Login shell Environment; unable to get back (failure, timeout, nothing to output)undefined. */
export async function probeLoginEnvironment(
  runner: ProbeRunner, shell: PlatformManifest['shell'], env: Record<string, string>,
): Promise<Map<string, string> | undefined> {
  if (shell.envProbeArgs.length === 0) return undefined;
  const result = await runner.run({ program: shell.program, args: shell.envProbeArgs, env, timeoutMs: PROBE_TIMEOUT_MS });
  if (!result.ok) return undefined;
  const parsed = parseEnvProbe(decoder.decode(result.stdout));
  return parsed.size === 0 ? undefined : parsed;
}

/** Take a quick picture and write it in.location.file;This system does not film (snapshotArgs I can't get it back.undefined. */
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
