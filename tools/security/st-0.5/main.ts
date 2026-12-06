// ST-0.5 Command line of the probe (10 § 11)ST-0.5 I'll see you later.USAGE Real shell access, etc.H-2 (packages/shell):
// The way to run is -- the person who runs the terminal lets the shell exit with the login code for the session, writes the login code and message token into a file (in addition to the location in question), then runs this probe.
// Exit code: 0; 1 detected or self-check failed; 2 parameter or input is problematic. No value retrieved in output.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseJsonObject } from '../../check/lib/json.js';
import { runSt05, type Probe05Result } from './probe.js';
import { defaultExcludes, defaultRoots, shortPath } from './roots.js';
import type { NeedleSpec } from './scan.js';

export const USAGE = [
  'node tools/dist/security/st-0.5/main.js --data-dir <数据目录> --needles <文件> [选项]',
  '  --data-dir <目录>    产品的数据目录（排除在“0 处”之外，但它的 logs/ 也要 0 处）',
  '  --needles <文件>     JSON 对象，键是名字、值是要找的字符串，如 {"loginCode":"…","sessionToken":"…"}；文件必须放在被查位置之外',
  '  --since <时间>       只读此后改过的文件（ISO 时间或毫秒时间戳）；建议填启动外壳之前的时刻',
  '  --home <目录>        主目录，默认取环境变量 HOME',
  '  --root <目录>        在默认位置之外再加一个要查的目录，可重复（如另一个临时目录）',
  '  --canary-dir <目录>  自检探针文件放的位置，默认 TMPDIR',
  '  --json <文件>        把报告（不含值）另存为 JSON',
].join('\n');

export interface CliOutcome { exit: number; lines: string[]; report?: Probe05Result }

function parseSince(text: string | undefined): number | undefined | 'bad' {
  if (text === undefined) return undefined;
  const value = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
  return Number.isFinite(value) ? value : 'bad';
}

function loadNeedles(file: string): { ok: true; needles: NeedleSpec[] } | { ok: false; reason: string } {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { ok: false, reason: `读不了检索值文件 ${file}：${error instanceof Error ? error.message : String(error)}` };
  }
  const parsed = parseJsonObject(file, text);
  if (!parsed.ok) return { ok: false, reason: `${file} 不是合法的 JSON 对象` };
  const needles: NeedleSpec[] = [];
  for (const [label, value] of Object.entries(parsed.doc.value)) {
    if (typeof value !== 'string' || value.length < 8) return { ok: false, reason: `${file} 里 ${label} 不是至少 8 个字符的字符串` };
    needles.push({ label, value });
  }
  return needles.length === 0 ? { ok: false, reason: `${file} 里一个检索值也没有` } : { ok: true, needles };
}

function within(target: string, dir: string): boolean {
  return target === dir || target.startsWith(`${dir}${path.sep}`);
}

export function describe(result: Probe05Result): string[] {
  const lines = [`自检：${result.selfCheck.ok ? '通过' : '失败'}（找到新探针文件 ${result.selfCheck.foundNew}，跳过旧探针文件 ${String(result.selfCheck.skippedOld)}）`];
  for (const [name, stats] of Object.entries(result.outside.roots)) lines.push(`  ${name}：${stats.exists ? `读了 ${stats.filesRead} 个文件，目录读不了 ${stats.dirsDenied} 个` : '不存在'}`);
  lines.push(`数据目录之外：${result.outside.hits.length} 处`, ...result.outside.hits.map((hit) => `  ${hit.path}  ${hit.labels.join(',')}`));
  lines.push(`数据目录 logs/：${result.dataDirLogs.exists ? `${result.dataDirLogs.hits.length} 处` : '没有这个目录'}`, ...result.dataDirLogs.hits.map((hit) => `  ${hit.path}  ${hit.labels.join(',')}`));
  lines.push(`数据目录其余文件（只作记录）：${result.dataDirOther.hits.length} 处`, ...result.dataDirOther.hits.map((hit) => `  ${hit.path}  ${hit.labels.join(',')}`));
  lines.push(...result.failures.map((failure) => `不通过：${failure}`), result.pass ? 'ST-0.5 PASS' : 'ST-0.5 FAIL');
  return lines;
}

export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>, now: () => number = Date.now): Promise<CliOutcome> {
  const bad = (...lines: string[]): CliOutcome => ({ exit: 2, lines: [...lines, USAGE] });
  let values;
  try {
    values = parseArgs({
      args: [...argv],
      allowPositionals: false,
      options: {
        'data-dir': { type: 'string' },
        needles: { type: 'string' },
        since: { type: 'string' },
        home: { type: 'string' },
        root: { type: 'string', multiple: true },
        'canary-dir': { type: 'string' },
        json: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return bad(error instanceof Error ? error.message : String(error));
  }
  const dataDir = values['data-dir'];
  const needlesFile = values.needles;
  if (dataDir === undefined || needlesFile === undefined) return bad('--data-dir 和 --needles 都要给');
  const since = parseSince(values.since);
  if (since === 'bad') return bad(`--since 看不懂：${values.since ?? ''}`);
  const home = path.resolve(values.home ?? env['HOME'] ?? '');
  if (home === path.resolve('')) return bad('没有主目录：给 --home，或设置环境变量 HOME');
  const canaryDir = values['canary-dir'] ?? env['TMPDIR'];
  if (canaryDir === undefined || canaryDir === '') return bad('没有自检目录：给 --canary-dir，或设置环境变量 TMPDIR');
  const loaded = loadNeedles(path.resolve(needlesFile));
  if (!loaded.ok) return bad(loaded.reason);

  const roots: Record<string, string> = defaultRoots(home, env);
  for (const extra of values.root ?? []) roots[`--root ${shortPath(path.resolve(extra), home)}`] = path.resolve(extra);
  const excludes = defaultExcludes(home);
  const needlesPath = path.resolve(needlesFile);
  const covered = Object.values(roots).some((root) => within(needlesPath, root)) && !excludes.some((entry) => within(needlesPath, entry)) && !within(needlesPath, path.resolve(dataDir));
  if (covered) return bad('检索值文件在被查的位置里，会把自己查出来：换个位置放（不要放在 Library 下或临时目录里）');

  const report = await runSt05({ dataDir, roots, excludes, needles: loaded.needles, ...(since === undefined ? {} : { since }), canaryDir, home });
  const lines = describe(report);
  if (values.json !== undefined) {
    fs.writeFileSync(path.resolve(values.json), `${JSON.stringify({ generatedAt: new Date(now()).toISOString(), ...report }, null, 2)}\n`);
    lines.push(`报告：${shortPath(path.resolve(values.json), home)}`);
  }
  return { exit: report.pass ? 0 : 1, lines, report };
}

if (import.meta.main) {
  const outcome = await runCli(process.argv.slice(2), process.env);
  for (const line of outcome.lines) console.log(line);
  process.exitCode = outcome.exit;
}
