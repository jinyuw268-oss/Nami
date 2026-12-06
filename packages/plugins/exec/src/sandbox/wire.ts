// Format between the service and the packaging programme (in the case of the machine)06b Section 6: Start-up statement (input)sandbox-run and the outcome document, sandbox-probe The output.
// Outcome document and probe The output was written by another process. We went in and checked it out. We had a problem with the packaging.
import type { LaunchRequest, LaunchSpec, SandboxSupport, StartedMarker, WrapperResult } from '@product/contracts';
import {
  array, boolean, integer, literal, object, oneOf, optional, string, union, id, type Schema,
} from '@product/protocol';

/** In the startup note, graceMs Default value (%2)06b Section 6.2.*/
export const DEFAULT_GRACE_MS = 3000;

export interface SpecInput {
  request: LaunchRequest;
  dataDir: string;
  servicePid: number;
  graceMs: number;
}

/** LaunchRequest To start description: policy Only enforce Timeband (%2)06b Section 6.2: none No time for that.*/
export function buildLaunchSpec(input: SpecInput): LaunchSpec {
  const { request } = input;
  return {
    v: 1, runId: request.runId, program: request.program, args: request.args, cwd: request.cwd, sandbox: request.sandbox,
    ...(request.sandbox === 'enforce' && request.policy !== undefined ? { policy: request.policy } : {}),
    env: request.env, dataDir: input.dataDir, servicePid: input.servicePid, graceMs: input.graceMs,
  };
}

const nullableInteger: Schema<number | null> = union(integer(), literal(null));
const nullableString: Schema<string | null> = union(string(), literal(null));

export const wrapperResultSchema: Schema<WrapperResult> = object({
  v: literal(1),
  runId: id('run'),
  setupError: optional(object({ code: oneOf(['bad_spec', 'unsupported_policy', 'spawn_failed', 'sandbox_failed']), message: string() })),
  pid: optional(integer({ min: 0 })),
  startedAt: optional(integer({ min: 0 })),
  endedAt: integer({ min: 0 }),
  exitCode: nullableInteger,
  signal: nullableString,
  killed: oneOf(['no', 'graceful', 'forced']),
  trigger: optional(oneOf(['stop', 'parent_gone', 'wall_limit'])),
  sandbox: oneOf(['enforce', 'none']),
  leftovers: array(object({ pid: integer({ min: 0 }), command: string() })),
  reaped: integer({ min: 0 }),
  mechanism: string(),
});

/** "Lived" tag (in the first place)06b Section 6.4: The packaging process is written at the moment when it is targeted; as in the outcome document, it is written by another process, which is verified first.*/
export const startedMarkerSchema: Schema<StartedMarker> = object({
  v: literal(1), runId: id('run'), pid: integer({ min: 0 }), startedAt: integer({ min: 0 }),
});

export const sandboxSupportSchema: Schema<SandboxSupport> = object({
  mechanism: string(),
  netModes: array(oneOf(['none', 'proxy'])),
  proxyOnlyLoopback: boolean(),
  loopbackDenyPorts: boolean(),
  unixSocketAllow: boolean(),
  writeDeny: boolean(),
  readAllowList: boolean(),
  execRestriction: boolean(),
  detection: array(oneOf(['os_error', 'os_log', 'inferred'])),
  limits: array(oneOf(['wall', 'processes', 'memory'])),
  userTempDir: optional(string()),
});
