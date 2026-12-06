// 启动本机服务的命令行、环境和启动口令（08 第 9.1 至 9.3 节；11 第 9.1 节）。
// 参数不含凭据：口令写进标准输入的第一行（boot），不放命令行和环境变量。
// 环境：整份继承外壳自己的环境，只去掉 NODE_OPTIONS（08 第 9.3 节“环境”：不再只带白名单变量；本机服务启动时再用登录 shell 取一次环境，那是 06 第 3.4 节的事，不在外壳）。
import path from 'node:path';
import { encodePipeLine, NODE_REQUIRED_ARGS } from '@product/protocol';
import type { LaunchSpec, SecureRandom } from './deps.js';

export interface LaunchInput {
  /** 附带的 Node（平台清单 runtime.node 解析出的绝对路径）。 */
  nodePath: string;
  /** 本机服务入口（平台清单 runtime.service 解析出的绝对路径）。 */
  servicePath: string;
  dataDir: string;
  /** 平台清单文件的绝对路径，交给本机服务的 --platform-manifest。 */
  platformManifestPath: string;
  /** 界面页面目录（ui 的构建产物）的绝对路径，交给本机服务的 --ui-dir（08 第 9.3 节必填）。 */
  uiDir: string;
  env: Readonly<Record<string, string | undefined>>;
}

/** 环境里不传给本机服务的变量（08 第 9.3 节、10 SR-44）。 */
export const ENV_DROPPED = Object.freeze(['NODE_OPTIONS'] as const);

export function serviceEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !ENV_DROPPED.some((dropped) => dropped === name)) out[name] = value;
  }
  return out;
}

/** 桌面模式的页面目录：应用包的 Contents/Resources/ui（11 第 9.2 节的布局；packaging/macos/bundle.json 的 layout.ui，有测试对着）。 */
export function defaultUiDir(resourcesPath: string): string {
  return path.join(resourcesPath, 'ui');
}

/** Node 的参数在脚本路径之前：--disable-sigusr1 取自 protocol，不带任何 --inspect 类参数。 */
export function serviceLaunchSpec(input: LaunchInput): LaunchSpec {
  return {
    program: input.nodePath,
    args: [...NODE_REQUIRED_ARGS, input.servicePath, '--data-dir', input.dataDir, '--mode', 'desktop', '--platform-manifest', input.platformManifestPath, '--ui-dir', input.uiDir],
    env: serviceEnv(input.env),
  };
}

const BOOT_SECRET_BYTES = 32;

/** `lgc_` 加 43 个字符（32 个随机字节的 base64url，无填充），形状同登录码。 */
export function makeBootSecret(random: SecureRandom): string {
  const bytes = random.bytes(BOOT_SECRET_BYTES);
  if (bytes.length !== BOOT_SECRET_BYTES) throw new RangeError(`启动口令要 ${BOOT_SECRET_BYTES} 个随机字节，拿到 ${bytes.length}`);
  return `lgc_${Buffer.from(bytes).toString('base64url')}`;
}

export function bootLine(bootSecret: string): string {
  return encodePipeLine({ type: 'boot', v: 1, bootSecret }).slice(0, -1);
}
