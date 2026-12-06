// 命令的环境与 shell 调用（06 第 3.4 节，平台清单 06b 第 9 节）。
// 环境整份继承：底子 = 本机服务自己的环境，盖上登录 shell 的探测结果，去掉 env.drop；再加 env.set、env.cacheVars、
// PRODUCT_SHELL_SNAPSHOT，沙箱里的运行再加代理变量（4.3）。没有白名单、没有 env.pluginPass、没有 exec.envPassExtra。
import { PATH_VARIABLES, type PathVariable, type PlatformManifest } from '@product/protocol';

export type PathVariableValues = Readonly<Record<PathVariable, string>>;

/**
 * 把平台清单字符串里的 ${home}、${tmp}、${dataDir}、${appRoot}、${scratch} 换成实际路径。
 * 清单加载时已经校验过只有这五个名字（protocol 的 pathTemplate）；values 少了某个名字就是调用方的错，直接抛出。
 */
export function expandPathVariables(text: string, values: Partial<Record<PathVariable, string>>): string {
  return text.replace(/\$\{([A-Za-z]+)\}/g, (whole, name: string) => {
    if (!(PATH_VARIABLES as readonly string[]).includes(name)) throw new RangeError(`不认识的路径变量：${whole}`);
    const value = values[name as PathVariable];
    if (value === undefined) throw new RangeError(`这里没有 ${whole} 的值`);
    return value;
  });
}

/** 取不到探测结果（失败、超时）时 probed 传 undefined，只用本机服务自己的环境（06 第 3.4 节）。 */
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
  /** 快照拍成了才有；有就设 PRODUCT_SHELL_SNAPSHOT。 */
  snapshotFile?: string;
  /** 沙箱里的运行才有：本 Agent 的代理端口（4.3）。不进沙箱的运行不设代理变量，直接联网。 */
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

/** 命令 = program + args + [snapshotLoad、换行、命令原文]；没有快照就只有命令原文（06 第 3.4 节）。05、执行记录、界面看到的都是命令原文。 */
export function shellInvocation(shell: PlatformManifest['shell'], command: string, withSnapshot: boolean): { program: string; args: string[] } {
  const text = withSnapshot && shell.snapshotLoad !== '' ? `${shell.snapshotLoad}\n${command}` : command;
  return { program: shell.program, args: [...shell.args, text] };
}
