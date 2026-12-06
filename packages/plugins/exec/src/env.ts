// The command environment and shell Call (06 Section 3.4, Platform List)06b Section 9)
// Environmental whole inheritance: Bottom = This machine serves its own environment, covers the login shell The results of the detection, remove them.env.drop;add env.set, env.cacheVars,
// PRODUCT_SHELL_SNAPSHOT, run in sandbox and proxy variable (4.3). No white list, no env.pluginPass No, I don't.exec.envPassExtra.
import { PATH_VARIABLES, type PathVariable, type PlatformManifest } from '@product/protocol';

export type PathVariableValues = Readonly<Record<PathVariable, string>>;

/**
 * Can not get folder: %s: %s home},${tmp},${dataDir},${appRoot},${scratch♪ Turn it on the real path.
 * The list was loaded with only five names.protocol It's...pathTemplate); values A name missing is the caller's fault. Just throw it out.
 */
export function expandPathVariables(text: string, values: Partial<Record<PathVariable, string>>): string {
  return text.replace(/\$\{([A-Za-z]+)\}/g, (whole, name: string) => {
    if (!(PATH_VARIABLES as readonly string[]).includes(name)) throw new RangeError(`不认识的路径变量：${whole}`);
    const value = values[name as PathVariable];
    if (value === undefined) throw new RangeError(`这里没有 ${whole} 的值`);
    return value;
  });
}

/** When detection results are not available (failure, timeout)probed Pass undefined, only service your environment (06 Section 3.4).*/
export function buildBaseEnvironment(
  service: Readonly<Record<string, string | undefined>>,
  probed: ReadonlyMap<string, string> | undefined,
  drop: readonly string[],
): Map<string, string> {
  const base = new Map<string, string>();
  for (const [name, value] of Object.entries(service)) if (value !== undefined) base.set(name, value);
  if (probed !== undefined) for (const [name, value] of probed) base.set(name, value);
  for (const name of drop) base.delete(name);
  return base;
}

export interface CommandEnvInput {
  base: ReadonlyMap<string, string>;
  env: PlatformManifest['env'];
  variables: PathVariableValues;
  /** You're gonna get a quick shot. You're gonna get a shot.PRODUCT_SHELL_SNAPSHOT. */
  snapshotFile?: string;
  /** The only thing that runs in the sandbox is Ben.Agent The proxy port (4.3). No proxy variables are used to run without sandboxing, and the network is directly connected.*/
  proxyPort?: number;
}

export const SNAPSHOT_VARIABLE = 'PRODUCT_SHELL_SNAPSHOT';

export function buildCommandEnv(input: CommandEnvInput): Record<string, string> {
  const result: Record<string, string> = Object.fromEntries(input.base);
  for (const [name, value] of Object.entries(input.env.set)) result[name] = expandPathVariables(value, input.variables);
  for (const [name, value] of Object.entries(input.env.cacheVars)) result[name] = expandPathVariables(value, input.variables);
  if (input.snapshotFile !== undefined) result[SNAPSHOT_VARIABLE] = input.snapshotFile;
  if (input.proxyPort !== undefined) {
    const url = `http://127.0.0.1:${input.proxyPort}`;
    for (const name of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) result[name] = url;
    for (const name of ['NO_PROXY', 'no_proxy']) result[name] = 'localhost,127.0.0.1,::1';
    result['NODE_USE_ENV_PROXY'] = '1';
  }
  return result;
}

/** Command =program + args + [snapshotLoad, change of line, order in original]; without snapshots, only the original order (06 Section 3.4).05, execution record, all seen in the interface.*/
export function shellInvocation(shell: PlatformManifest['shell'], command: string, withSnapshot: boolean): { program: string; args: string[] } {
  const text = withSnapshot && shell.snapshotLoad !== '' ? `${shell.snapshotLoad}\n${command}` : command;
  return { program: shell.program, args: [...shell.args, text] };
}
