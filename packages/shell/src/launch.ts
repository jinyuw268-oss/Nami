// Order line, environment and start-up password to activate this machine service (08 Section 9.1 to 9.3; 11 Section 9.1).
// Parameters are not supported: passwords are written into the first line of the standard input (in the first line of the entry)boot) without command lines and environment variables.
// Environment: the whole shell is inherited from its own environment, only removed NODE_OPTIONS (08 Section 9.3 "Environment": no longer only white list variables; login on start-up of this machine service shell Take one environment, that's 06 Section 3.4, not the shell.
import path from 'node:path';
import { encodePipeLine, NODE_REQUIRED_ARGS } from '@product/protocol';
import type { LaunchSpec, SecureRandom } from './deps.js';

export interface LaunchInput {
  /** By-product.Node (List of Platforms)runtime.node The absolute path that you're dissolving.*/
  nodePath: string;
  /** Service portal (platform list)runtime.service The absolute path that you're dissolving.*/
  servicePath: string;
  dataDir: string;
  /** Absolute path of Platform List file, to be provided to this machine --platform-manifest. */
  platformManifestPath: string;
  /** Interface Page Directory (Phone)ui The absolute path to the machine's service--ui-dir (08 Section 9.3 to be completed)*/
  uiDir: string;
  env: Readonly<Record<string, string | undefined>>;
}

/** Variables not transmitted to the service in the environment (08 Section 9.3, 10)SR-44). */
export const ENV_DROPPED = Object.freeze(['NODE_OPTIONS'] as const);

export function serviceEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !ENV_DROPPED.some((dropped) => dropped === name)) out[name] = value;
  }
  return out;
}

/** Page directory in desktop mode: for application packages Contents/Resources/ui (11) The layout of Section 9.2; packaging/macos/bundle.json It's...layout.ui There's a test on it.*/
export function defaultUiDir(resourcesPath: string): string {
  return path.join(resourcesPath, 'ui');
}

/** Node the parameters are before the script path: -disable-sigusr1 From protocol♪ Without any-- ♪inspect Class parameters*/
export function serviceLaunchSpec(input: LaunchInput): LaunchSpec {
  return {
    program: input.nodePath,
    args: [...NODE_REQUIRED_ARGS, input.servicePath, '--data-dir', input.dataDir, '--mode', 'desktop', '--platform-manifest', input.platformManifestPath, '--ui-dir', input.uiDir],
    env: serviceEnv(input.env),
  };
}

const BOOT_SECRET_BYTES = 32;

/** `lgc_`Add 43 characters (32 random bytes)base64url No fill, shape and login.*/
export function makeBootSecret(random: SecureRandom): string {
  const bytes = random.bytes(BOOT_SECRET_BYTES);
  if (bytes.length !== BOOT_SECRET_BYTES) throw new RangeError(`启动口令要 ${BOOT_SECRET_BYTES} 个随机字节，拿到 ${bytes.length}`);
  return `lgc_${Buffer.from(bytes).toString('base64url')}`;
}

export function bootLine(bootSecret: string): string {
  return encodePipeLine({ type: 'boot', v: 1, bootSecret }).slice(0, -1);
}
