// check:release（11 第 3.3 节；SR-78、SR-82；CR-14）：对打好的 .app 查密钥、测试替身与测试入口、熔断位、布局、签名。不在 verify 里（它要有成品）。
// 用法：npm run check:release -- --report out/app/build-info.json，或分别用 --app、--metafiles、--mode 指定；其余参数交给共用的命令行解析。
// 平台清单（REL-PLATFORM）：包里的 platform.json 过 protocol 的校验、指向应用包里面的三个字段没有绝对路径；打包第 5 步已拦过一次，这里再核成品。
// 本轮不查：随包许可证里的依赖清单与价格数据、服务商目录与形象包、release 档的外壳设置、公证状态。
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './lib/files.js';
import { parseJsonObject, readJsonFile } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { parseCheckArgs } from './lib/options.js';
import { checkTestOnly, finding, scanSecrets, SECRETS, TEST_ONLY, walk, type Tree } from './lib/release-scan.js';
import { loadBundleConfig, type BundleConfig } from '../package/config.js';
import { run as runProcess } from '../package/exec.js';
import { frameworkBinary, fuseMismatches, readFuseStates } from '../package/fuses.js';
import { checkPlatformText } from '../package/platform-paths.js';
import type { Runner } from '../package/inspect.js';

export interface ReleaseOptions {
  root: string;
  app: string;
  metafiles: string | undefined;
  mode: 'local' | 'release';
  config: BundleConfig;
  run: Runner;
}

const FUSES = 'SR-78';
const LAYOUT = 'REL-LAYOUT';
const PLATFORM = 'REL-PLATFORM';
const SIGN = 'REL-SIGN';
const BROWSER = /^(?:Chrome for Testing|chrome-headless-shell|ms-playwright)/i;

async function checkLayout(options: ReleaseOptions, app: string, tree: Tree): Promise<RawFinding[]> {
  const out: RawFinding[] = [];
  const { layout, tools } = options.config;
  for (const [key, relative] of Object.entries(layout)) {
    if (!fs.existsSync(path.join(app, relative))) out.push(finding(LAYOUT, relative, `布局里的 ${key} 不在：${relative}`, '11 第 9.2 节要求它；检查打包配置的 bundles、copies 与暂存步骤'));
  }
  const plist = await options.run(tools.plutil, ['-convert', 'json', '-o', '-', path.join(app, 'Contents', 'Info.plist')]);
  const parsed = plist.code === 0 ? parseJsonObject('Info.plist', plist.stdout) : undefined;
  if (parsed?.ok !== true) out.push(finding(LAYOUT, 'Contents/Info.plist', `读不了 Info.plist：${plist.stderr.trim()}`, '检查成品是不是完整的 .app'));
  else if (typeof parsed.doc.value['NSLocalNetworkUsageDescription'] !== 'string') out.push(finding(LAYOUT, 'Contents/Info.plist', 'Info.plist 缺 NSLocalNetworkUsageDescription', '11 第 3.3 节要求它；打包时用 extendInfo 写进去'));
  const browserRoots = [...tree.dirs, ...tree.files].filter((entry) => BROWSER.test(path.posix.basename(entry)) && !BROWSER.test(path.posix.basename(path.posix.dirname(entry))));
  for (const entry of browserRoots) out.push(finding(LAYOUT, entry, `包里有浏览器：${path.posix.basename(entry)}`, '安装包不带浏览器（11 第 3.3 节）；检查拷贝配置'));
  return out;
}

function checkPlatform(options: ReleaseOptions, app: string): RawFinding[] {
  const relative = options.config.layout.platform;
  const file = path.join(app, relative);
  // 文件不在是布局那条的事。
  if (!fs.existsSync(file)) return [];
  const checked = checkPlatformText(fs.readFileSync(file, 'utf8'), options.config.layout, relative);
  return checked.ok ? [] : [finding(PLATFORM, relative, checked.reason, '打包用的平台清单只许相对应用包目录写三个位置（Z-381）；改 packaging/<系统>/platform.json 后重新出包')];
}

async function checkFuses(options: ReleaseOptions, app: string): Promise<RawFinding[]> {
  const read = await readFuseStates(frameworkBinary(app));
  const file = 'Contents/Frameworks/Electron Framework.framework/Electron Framework';
  if (!read.ok) return [finding(FUSES, file, read.reason, '检查成品是不是完整的 .app')];
  return fuseMismatches(read.states, options.config.fuses[options.mode]).map((wrong) =>
    finding(FUSES, file, `熔断位 ${wrong.name} 是 ${wrong.actual}，${options.mode} 档要是 ${wrong.expected}（SR-78、D-17）`, '熔断位在签名之前由 tools/package/fuses.ts 改；检查打包配置的 fuses 与 Electron 版本'),
  );
}

async function checkSignature(options: ReleaseOptions): Promise<RawFinding[]> {
  // release 档的签名与公证在用户的终端做，这里不核对（11 第 9.4 节）。
  if (options.mode === 'release') return [];
  const result = await options.run(options.config.tools.codesign, ['--verify', '--deep', '--strict', '--verbose=2', options.app]);
  return result.code === 0 ? [] : [finding(SIGN, 'Contents', `codesign --verify --deep --strict 退出码 ${result.code}：${(result.stderr || result.stdout).trim()}`, '重新出包；签名在熔断位之后做，改了包里的文件要重签')];
}

export function makeReleaseCheck(options: ReleaseOptions): CheckDefinition {
  return {
    name: 'release',
    rules: [SECRETS, TEST_ONLY, FUSES, LAYOUT, PLATFORM, SIGN],
    fileScoped: false,
    async run(ctx: CheckContext): Promise<RawFinding[]> {
      const app = options.app;
      if (!fs.existsSync(path.join(app, 'Contents'))) return [finding(LAYOUT, app, `${app} 不是 .app（没有 Contents/）`, '用 --app 指到打好的 .app，或用 --report 指到 build-info.json')];
      const tree = walk(app);
      const bytes = tree.files.reduce((sum, file) => sum + fs.lstatSync(path.join(app, file)).size, 0);
      const testOnly = checkTestOnly(options, app, tree);
      ctx.summary['mode'] = options.mode;
      ctx.summary['app'] = path.basename(app);
      ctx.summary['files'] = tree.files.length;
      ctx.summary['bytes'] = bytes;
      ctx.summary['testOnlyEntries'] = testOnly.entries;
      ctx.summary['helper'] = fs.existsSync(path.join(app, options.config.layout.helper)) ? 'present' : 'absent';
      return [...scanSecrets(app, tree, options.config), ...testOnly.findings, ...(await checkFuses(options, app)), ...(await checkLayout(options, app, tree)), ...checkPlatform(options, app), ...(await checkSignature(options))];
    },
  };
}

export type ReleaseArgs = { ok: true; app: string; metafiles: string | undefined; mode: 'local' | 'release'; rest: string[] } | { ok: false; reason: string };

const OWN = new Set(['--report', '--app', '--metafiles', '--mode']);

export function parseReleaseArgs(argv: readonly string[]): ReleaseArgs {
  const own = new Map<string, string>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (OWN.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { ok: false, reason: `${arg} 后面要有值` };
      own.set(arg, value);
      i++;
    } else rest.push(arg);
  }
  let app = own.get('--app');
  let metafiles = own.get('--metafiles');
  let mode = own.get('--mode');
  const report = own.get('--report');
  if (report !== undefined) {
    const dir = path.dirname(path.resolve(report));
    let info;
    try {
      info = readJsonFile(dir, path.basename(report)).value;
    } catch (error) {
      // 预期失败：build-info.json 不在或不是合法的 JSON。
      return { ok: false, reason: `读不了 ${report}：${error instanceof Error ? error.message : String(error)}` };
    }
    if (app === undefined && typeof info['app'] === 'string') app = path.resolve(dir, info['app']);
    if (metafiles === undefined && typeof info['metafiles'] === 'string') metafiles = path.resolve(dir, info['metafiles']);
    if (mode === undefined && typeof info['mode'] === 'string') mode = info['mode'];
  }
  if (app === undefined) return { ok: false, reason: '要用 --report 或 --app 指出要检查的 .app' };
  if (mode !== 'local' && mode !== 'release') return { ok: false, reason: `要用 --mode（或 --report 里的 mode）指出档位，只认 local、release，收到 ${mode === undefined ? '（没写）' : JSON.stringify(mode)}` };
  return { ok: true, app, metafiles, mode, rest };
}

// 共用参数里的 --root；参数写错时先用默认根，让 main 按“脚本自己出错”打印。
function rootOf(rest: readonly string[]): string {
  try {
    return parseCheckArgs(rest, repoRoot).root;
  } catch {
    // 预期失败：共用参数写错，由 main 报。
    return repoRoot;
  }
}

async function releaseMain(argv: readonly string[]): Promise<0 | 1 | 2> {
  const parsed = parseReleaseArgs(argv);
  if (!parsed.ok) {
    console.log(`ERROR ${parsed.reason}`);
    console.log('CHECK release FAIL findings=0 allow_used=0');
    return 2;
  }
  const root = rootOf(parsed.rest);
  const config = loadBundleConfig(root);
  if (!config.ok) {
    console.log(`ERROR packaging/macos/bundle.json 有问题：${config.problems.join('；')}`);
    console.log('CHECK release FAIL findings=0 allow_used=0');
    return 2;
  }
  return main(makeReleaseCheck({ root, app: parsed.app, metafiles: parsed.metafiles, mode: parsed.mode, config: config.config, run: runProcess }), parsed.rest);
}

if (import.meta.main) process.exitCode = await releaseMain(process.argv.slice(2));
