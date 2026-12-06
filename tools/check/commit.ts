// check:commit (11) Section 3.2; Rules CR-14, CR-17, CR-20, CR-21, check:commit: Check the temporary storage area before submitting, tape--message We'll check it out.
// Usage: npm run check:commit [-- --message< Annotations >. Checking for temporary storage ( < Notes > ).git commit The temporary index in the hook.
// - Take--message Only to check the description and size: the size limit is determined by "a big change" in the description; only the path and the path that is stored on the hold is checked from time to time verify Reconciliation.
// git Only the path is checked when generating the submission (merger, retreat, selection)CR-14).
import fs from 'node:fs';
import path from 'node:path';
import { DIGEST_EXCLUDED } from '../verify/digest.js';
import { citedDigests, formatProblems, hasApproval, isNone, parseMessage, type ParsedMessage } from './lib/commit-message.js';
import { isTestArtifact, LIMITS, measure, needsConsent, pathProblem } from './lib/commit-rules.js';
import { git, underAny } from './lib/files.js';
import { isRecord, parseJsonObject } from './lib/json.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { gitInProgress, readStaged, stagedSha256, type StagedChange } from './lib/staged.js';

export interface CommitOptions { message?: { name: string; text: string } }

const RULES = ['CR-14', 'CR-17', 'CR-20', 'CR-21', 'check:commit'];

interface VerifyReport { file: string; digest: string; files: ReadonlyMap<string, string> }

const REPORT_NAME = /^verify-(fast-)?(\d{8}-\d{6}-\d{3})\.json$/;

// Yes.p1/Sub-brand < Code > (excluding p1/main- Yes.verify:fast Report of the Secretary-General on the implementation of the Declaration on the Granting of Independence to Colonial Countries and Peoples p1/main Only through p1-merge It runs the whole set of the merged tree.
// No branch names, no other branch, only full.
function acceptsFast(root: string): boolean {
  let branch: string;
  try {
    branch = git(root, ['symbolic-ref', '--short', '-q', 'HEAD']).trim();
  } catch {
    // Expected failure: when separating the head pointer symbolic-ref Quit with non-zero.
    return false;
  }
  return branch.startsWith('p1/') && branch !== 'p1/main';
}

function complain(found: RawFinding[], rule: string, file: string, line: number, message: string, hint: string): void {
  found.push({ rule, file, line, col: 1, message, hint });
}

// out/reports/The latest run-in.verify Reporting: fast For the real time package (verify-Run-in.json and verify:fast..of the verify-fast-Run-in.json The blogger says:
// Otherwise, you'll have to accept the whole set; the latest one is not for reconciliation, so you can write down the reason.undefined I don't want to go back earlier.
function latestVerify(root: string, fast: boolean, command: string, found: RawFinding[]): VerifyReport | undefined {
  const dir = path.join(root, 'out', 'reports');
  const candidates = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).flatMap((name) => {
    const match = REPORT_NAME.exec(name);
    return match === null || (match[1] !== undefined && !fast) ? [] : [{ name, runId: match[2] ?? '', full: match[1] === undefined }];
  });
  candidates.sort((a, b) => (a.runId === b.runId ? Number(a.full) - Number(b.full) : a.runId < b.runId ? -1 : 1));
  const name = candidates.at(-1)?.name;
  if (name === undefined) {
    complain(found, 'check:commit', 'out/reports', 1, '没有 verify 报告，没法确认暂存的就是验证过的文件', `先运行 ${command}（11 第 11.3 节：报告里的文件摘要要与要提交的文件一致）`);
    return undefined;
  }
  const file = `out/reports/${name}`;
  const parsed = parseJsonObject(file, fs.readFileSync(path.join(dir, name), 'utf8'));
  if (!parsed.ok) {
    complain(found, 'check:commit', file, 1, `verify 报告不是合法的 JSON：${parsed.message}`, `重新运行 ${command}`);
    return undefined;
  }
  const report = parsed.doc.value;
  const digest = report['digest'];
  const modes = fast ? ['full', 'fast'] : ['full'];
  if (report['kind'] !== 'verify' || !modes.includes(String(report['mode'])) || !isRecord(digest) || typeof digest['value'] !== 'string' || !isRecord(digest['files'])) {
    complain(found, 'check:commit', file, 1, '这份报告不是能对账的 verify 报告（缺逐文件摘要）', `重新运行 ${command}`);
    return undefined;
  }
  if (report['profile'] !== 'local') {
    complain(found, 'check:commit', file, 1, `最近一次 verify 用的是 ${String(report['profile'])} 档，不算验证过（ci 档允许有没运行的测试）`, `提交前跑本机的默认档：${command}`);
    return undefined;
  }
  if (report['result'] !== 'pass') {
    complain(found, 'check:commit', file, 1, `最近一次 verify 的结果是 ${String(report['result'])}，没通过`, `先让 ${command} 通过，再提交`);
    return undefined;
  }
  const files = new Map<string, string>();
  for (const [key, value] of Object.entries(digest['files'])) if (typeof value === 'string') files.set(key, value);
  return { file, digest: digest['value'], files };
}

// Pending documents within summary (exclusion)out/, tools/experiments/, the symbol link and submodule are not in the summary)verify The document-by-document summary is consistent.
function reconcile(root: string, staged: readonly StagedChange[], found: RawFinding[]): { required: boolean; report: VerifyReport | undefined; command: string } {
  const fast = acceptsFast(root);
  const command = fast ? 'npm run verify:fast' : 'npm run verify';
  const relevant = staged.filter((change) => !underAny(change.path, DIGEST_EXCLUDED) && change.mode !== '120000' && change.mode !== '160000');
  if (relevant.length === 0) return { required: false, report: undefined, command };
  const report = latestVerify(root, fast, command, found);
  if (report === undefined) return { required: true, report: undefined, command };
  const hint = `重新运行 ${command}，再提交（对账用的报告：${report.file}）`;
  for (const change of relevant) {
    const expected = report.files.get(change.path);
    if (change.status === 'D') {
      if (expected !== undefined) complain(found, 'check:commit', change.path, 1, '验证之后才删掉的文件，报告里还有它', hint);
    } else if (expected === undefined) {
      complain(found, 'check:commit', change.path, 1, '验证之后才出现的文件，报告里没有它', hint);
    } else if (stagedSha256(root, change) !== expected) {
      complain(found, 'check:commit', change.path, 1, '验证之后又改过：暂存的内容与 verify 报告里的不一致', hint);
    }
  }
  return { required: true, report, command };
}

function names(changes: readonly StagedChange[]): string {
  return `${changes.slice(0, 3).map((change) => change.path).join('、')}${changes.length > 3 ? ' 等' : ''}`;
}

function checkMessage(
  message: { name: string; text: string }, parsed: ParsedMessage, staged: readonly StagedChange[], verified: { required: boolean; report: VerifyReport | undefined; command: string }, found: RawFinding[],
): void {
  const { required, report, command } = verified;
  const { name } = message;
  for (const problem of formatProblems(parsed)) complain(found, 'CR-21', name, problem.line, problem.message, problem.hint);
  // CR-17 Change existing tests, kits, gold files, acceptance entries to "test changes"; change existing check scripts, and allow exemption lists (user, or architect, billboard, decision number).
  const touched = staged.filter((change) => change.status !== 'A' && isTestArtifact(change.path));
  const testSection = parsed.sections.get('测试改动');
  if (touched.length > 0 && (testSection === undefined || isNone(testSection.text))) {
    complain(found, 'CR-17', name, testSection?.line ?? 1, `改了 ${touched.length} 个既有的测试、夹具、黄金文件或验收条目（${names(touched)}），“测试改动：”不能写“无”`, '写出为什么改、改了什么期望；改期望值、删测试要先报架构师（11 第 2.3 节第 3 项，裁决 Z-216）');
  }
  const guarded = staged.filter(needsConsent);
  if (guarded.length > 0 && !hasApproval(message.text)) {
    complain(found, 'CR-17', name, 1, `改了既有的检查脚本或豁免清单（${names(guarded)}），说明里没有“已获用户同意：<日期、一句话>”或“已获架构师同意：<日期>，<台账或裁决编号>”`, '先报架构师（11 第 2.3 节第 10 项，裁决 Z-216），同意后在说明里写上日期和依据编号，如“已获架构师同意：2026-11-12，裁决 Z-216”');
  }
  // CR-20: Count only packages/and tools/(See lib/commit-rules.ts It's...measure).
  const size = measure(staged);
  if (size.files > LIMITS.files || size.lines > LIMITS.lines || size.packages.length > LIMITS.packages) {
    const big = parsed.sections.get('大改动');
    if (big === undefined || isNone(big.text) || !hasApproval(big.text)) {
      complain(found, 'CR-20', name, big?.line ?? 1, `这次改了 ${size.files} 个文件、${size.lines} 行增删、${size.packages.length} 个包，超过上限（${LIMITS.files} 个文件、${LIMITS.lines} 行、${LIMITS.packages} 个包）`, '拆成几个提交；拆不开先报架构师（11 第 2.3 节第 8 项，Z-291），同意后加一行“大改动：<理由>；已获架构师同意：<日期>，<台账或裁决编号>”（用户直接点名的写“已获用户同意：<日期、一句话>”）');
    }
  }
  if (!required) return;
  const section = parsed.sections.get('验证');
  if (section === undefined) return;
  const cited = citedDigests(section.text);
  if (cited.length === 0) {
    complain(found, 'CR-21', name, section.line, '“验证：”里没有“digest <8 位>”', `写成“…；报告 out/reports/<文件> digest <8 位>”（11 第 10.3 节）；先运行 ${command}`);
  } else if (report !== undefined) {
    const want = report.digest.slice(0, 8);
    for (const digest of cited.filter((candidate) => candidate !== want)) {
      complain(found, 'check:commit', name, section.line, `“验证：”里写的 digest ${digest} 不是对账那份 verify 报告的 ${want}`, `改成 digest ${want}，或重新运行 ${command} 后照新的写`);
    }
  }
}

export function createCheck(options: CommitOptions): CheckDefinition {
  return {
    name: 'commit',
    rules: RULES,
    fileScoped: false,
    run(ctx) {
      const found: RawFinding[] = [];
      const staged = readStaged(ctx.root);
      for (const change of staged.filter((candidate) => candidate.status !== 'D')) {
        const reason = pathProblem(change.path);
        if (reason !== undefined) complain(found, 'CR-14', change.path, 1, `暂存了不该进仓库的文件：${reason}`, '把它移出这次提交：git restore --staged -- <路径>（文件本身不动）；如果是真的密钥，不要复述内容，只报告文件和行号，请用户处理');
      }
      const parsed = options.message === undefined ? undefined : parseMessage(options.message.text);
      if (gitInProgress(ctx.root) !== undefined || parsed?.generated === true) return found;
      const verified = reconcile(ctx.root, staged, found);
      if (options.message !== undefined && parsed !== undefined) checkMessage(options.message, parsed, staged, verified, found);
      return found;
    },
  };
}

export const check: CheckDefinition = createCheck({});

// In the line of command--message< File|: - indicates reading from standard input. The rest of the parameters are sent to the inspection frame.
export function extractMessageArg(argv: readonly string[]): { rest: string[]; message?: string } {
  const rest: string[] = [];
  let message: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg !== '--message') {
      rest.push(arg);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error('--message 后面要有说明文件的路径（- 表示从标准输入读）');
    message = value;
    i += 1;
  }
  return message === undefined ? { rest } : { rest, message };
}

export async function runCli(argv: readonly string[], print: (line: string) => void = console.log): Promise<0 | 1 | 2> {
  let extracted: { rest: string[]; message?: string };
  try {
    extracted = extractMessageArg(argv);
  } catch (error) {
    // Expected failure: error in command line parameters, reporting by Script Error by Yourself.
    print(`ERROR ${error instanceof Error ? error.message : String(error)}`);
    print('CHECK commit FAIL findings=0 allow_used=0');
    return 2;
  }
  const { rest, message } = extracted;
  const options: CommitOptions = message === undefined ? {} : { message: { name: message === '-' ? '<提交说明>' : path.basename(message), text: fs.readFileSync(message === '-' ? 0 : message, 'utf8') } };
  return main(createCheck(options), rest, print);
}

if (import.meta.main) process.exitCode = await runCli(process.argv.slice(2));
