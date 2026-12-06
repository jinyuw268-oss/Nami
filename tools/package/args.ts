// npm run package -- --mode local|release Order line (11 § 9.3.
import { parseArgs } from 'node:util';
import { DEFAULT_CONFIG } from './config.js';

export interface PackageArgs {
  mode: 'local' | 'release';
  variant: string | undefined;
  config: string;
  downloadDir: string | undefined;
  out: string;
  skipVerify: boolean;
}
export type ParsedArgs = { ok: true; args: PackageArgs } | { ok: false; reason: string };

export const USAGE = `用法：npm run package -- --mode local|release [选项]
  --mode local|release   必须写。release 档（Developer ID 签名、公证）现在没做，要用户在自己的终端做
  --variant <后缀>       测试构建：应用名加 -<后缀>，bundle id 加 .<后缀>（小写字母、数字、连字符，最长 16 个字符）
  --config <文件>        打包配置，默认 ${DEFAULT_CONFIG}
  --download-dir <目录>  setup 取回压缩包的目录，默认 $HOME/.local/share/team-agent/toolchain/_download
  --out <目录>           产物目录，默认 out/app
  --skip-verify          不跑第 1 步的 verify（只许配 --mode local；其他档带它会报错退出。正式出包不要带）`;

export function parsePackageArgs(argv: readonly string[]): ParsedArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        mode: { type: 'string' },
        variant: { type: 'string' },
        config: { type: 'string', default: DEFAULT_CONFIG },
        'download-dir': { type: 'string' },
        out: { type: 'string', default: 'out/app' },
        'skip-verify': { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    // Expected failure: Unknown options or missing parameters, handing over the description to the caller for printing.
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const { values, positionals } = parsed;
  if (positionals.length > 0) return { ok: false, reason: `多余的参数：${positionals.join(' ')}` };
  const mode = values.mode;
  if (mode !== 'local' && mode !== 'release') return { ok: false, reason: `--mode 必须写，只认 local 或 release，收到 ${mode === undefined ? '（没写）' : JSON.stringify(mode)}` };
  if (values['skip-verify'] && mode !== 'local') return { ok: false, reason: `--skip-verify 只许和 --mode local 一起用，--mode ${mode} 不能跳过 verify` };
  return {
    ok: true,
    args: { mode, variant: values.variant, config: values.config, downloadDir: values['download-dir'], out: values.out, skipVerify: values['skip-verify'] },
  };
}
