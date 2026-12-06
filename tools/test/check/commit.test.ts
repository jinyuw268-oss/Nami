import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCheck, runCli } from '../../check/commit.js';
import type { CheckReport } from '../../check/lib/report.js';
import { runCheck } from '../../check/lib/run.js';
import { computeDigest } from '../../verify/digest.js';
import { git, makeRepo, stage } from '../git-support.js';
import { writeFiles } from '../support.js';

const REPORT = 'verify-20261111-100000-000.json';

// Photo computeDigest Now generate a copy verify Report in out/reports/, return 8 bits in front of the summary.
function writeVerify(root: string, overrides: Record<string, unknown> = {}, name = REPORT): string {
  const digest = computeDigest(root);
  const report = { kind: 'verify', mode: 'full', profile: 'local', result: 'pass', digest, ...overrides };
  writeFiles(root, { [`out/reports/${name}`]: `${JSON.stringify(report, null, 2)}\n` });
  return digest.value.slice(0, 8);
}

async function run(root: string, message?: string): Promise<CheckReport> {
  return runCheck(createCheck(message === undefined ? {} : { message: { name: 'COMMIT_EDITMSG', text: message } }), root, { kind: 'staged' });
}

function brief(report: CheckReport, rule?: string): string[] {
  return report.findings.filter((f) => rule === undefined || f.rule === rule).map((f) => `${f.rule} ${f.file}:${f.line}`);
}

function goodMessage(digest: string): string {
  return ['P1-03: 测试用的提交说明', '', '为什么：测一测。', `验证：npm run verify → VERIFY PASS；报告 out/reports/${REPORT} digest ${digest}`, '影响：无', '测试改动：无', ''].join('\n');
}

test('[CR-14] 暂存了 .env、私钥、产物目录、原件目录要报，.env.example 与删除 .env 的提交不报', async () => {
  const root = makeRepo('commit-paths', { '.env': 'OLD=1\n', 'a.txt': 'x\n' });
  stage(root, { '.env': null, '.env.example': 'A=\n', '.env.local': 'B=1\n', 'keys/id_rsa': 'k\n', 'x/out/a.txt': 'o\n', 'agent形象/a.png': 'p\n', 'ok.txt': 'fine\n' });
  const report = await run(root);
  assert.deepEqual(brief(report, 'CR-14').sort(), ['CR-14 .env.local:1', 'CR-14 agent形象/a.png:1', 'CR-14 keys/id_rsa:1', 'CR-14 x/out/a.txt:1']);
});

test('[check:commit] 对账：没有报告报；有通过的报告且暂存的就是验证过的内容不报', async () => {
  const root = makeRepo('commit-verify', { 'a.txt': 'one\n' });
  stage(root, { 'a.txt': 'ONE\n' });
  assert.deepEqual(brief(await run(root)), ['check:commit out/reports:1']);
  writeVerify(root);
  assert.deepEqual(brief(await run(root)), []);
});

test('[check:commit] 对账：验证之后又改过、才出现的、才删掉的文件都报在那个文件上', async () => {
  const root = makeRepo('commit-drift', { 'a.txt': 'one\n', 'b.txt': 'two\n', 'c.txt': 'three\n' });
  stage(root, { 'a.txt': 'ONE\n', 'b.txt': 'TWO\n' });
  writeVerify(root);
  stage(root, { 'a.txt': 'changed after verify\n', 'd.txt': 'new after verify\n', 'c.txt': null });
  const report = await run(root);
  assert.deepEqual(brief(report), ['check:commit a.txt:1', 'check:commit c.txt:1', 'check:commit d.txt:1']);
  assert.match(report.findings.find((f) => f.file === 'a.txt')?.message ?? '', /验证之后又改过/);
  assert.match(report.findings.find((f) => f.file === 'd.txt')?.message ?? '', /才出现/);
  assert.match(report.findings.find((f) => f.file === 'c.txt')?.message ?? '', /才删掉/);
});

test('[check:commit] 对账：报告没通过、不是本机默认档、只有 verify:fast 的报告，都不算验证过', async () => {
  const cases: [string, Record<string, unknown>, string, string][] = [
    ['fail', { result: 'fail' }, REPORT, `out/reports/${REPORT}`],
    ['ci', { profile: 'ci' }, REPORT, `out/reports/${REPORT}`],
    ['fast', {}, 'verify-fast-20261111-100000-000.json', 'out/reports'],
  ];
  for (const [label, overrides, name, where] of cases) {
    const root = makeRepo(`commit-bad-report-${label}`, { 'a.txt': 'one\n' });
    stage(root, { 'a.txt': 'ONE\n' });
    writeVerify(root, overrides, name);
    assert.deepEqual(brief(await run(root)), [`check:commit ${where}:1`], label);
  }
});

const FAST = 'verify-fast-20261111-110000-000.json';
const fast = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ mode: 'fast', ...overrides });

function onBranch(root: string, branch: string): void {
  git(root, ['switch', '-q', '-c', branch]);
}

test('[check:commit] 在 p1/<代号> 分支上认 verify:fast 的报告：通过、暂存的就是验证过的内容、说明里的 digest 是它的，都不报（Z-481）', async () => {
  const root = makeRepo('commit-fast-ok', { 'a.txt': 'one\n' });
  onBranch(root, 'p1/x');
  stage(root, { 'a.txt': 'ONE\n' });
  const digest = writeVerify(root, fast(), FAST);
  assert.deepEqual(brief(await run(root)), []);
  assert.deepEqual(brief(await run(root, goodMessage(digest))), []);
});

test('[check:commit] main、p1/main 上只有 verify:fast 的报告照旧报，提示跑整套；p1/<代号> 上的提示是 verify:fast（Z-481）', async () => {
  for (const branch of ['main', 'p1/main']) {
    const root = makeRepo(`commit-fast-${branch.replace('/', '-')}`, { 'a.txt': 'one\n' });
    if (branch !== 'main') onBranch(root, branch);
    stage(root, { 'a.txt': 'ONE\n' });
    writeVerify(root, fast(), FAST);
    const report = await run(root);
    assert.deepEqual(brief(report), ['check:commit out/reports:1'], branch);
    assert.match(report.findings[0]?.hint ?? '', /npm run verify（/, branch);
  }
  const mine = makeRepo('commit-fast-hint', { 'a.txt': 'one\n' });
  onBranch(mine, 'p1/x');
  stage(mine, { 'a.txt': 'ONE\n' });
  assert.match((await run(mine)).findings[0]?.hint ?? '', /npm run verify:fast/);
});

test('[check:commit] p1/<代号> 上按运行号取最新的一份：它没通过或是 ci 档就报，不往回找更早通过的整套报告（Z-481）', async () => {
  for (const [label, overrides] of [['fail', { result: 'fail' }], ['ci', { profile: 'ci' }]] as const) {
    const root = makeRepo(`commit-fast-latest-${label}`, { 'a.txt': 'one\n' });
    onBranch(root, 'p1/x');
    stage(root, { 'a.txt': 'ONE\n' });
    writeVerify(root);
    writeVerify(root, fast(overrides), FAST);
    assert.deepEqual(brief(await run(root)), [`check:commit out/reports/${FAST}:1`], label);
  }
});

test('[check:commit] p1/<代号> 上对账用 verify:fast 的逐文件摘要：之后又改过的报；说明里写的是更早那份整套报告的 digest 也报（Z-481）', async () => {
  const root = makeRepo('commit-fast-drift', { 'a.txt': 'one\n' });
  onBranch(root, 'p1/x');
  stage(root, { 'a.txt': 'ONE\n' });
  const older = writeVerify(root);
  stage(root, { 'b.txt': 'two\n' });
  const newer = writeVerify(root, fast(), FAST);
  assert.notEqual(older, newer);
  assert.deepEqual(brief(await run(root, goodMessage(older))), ['check:commit COMMIT_EDITMSG:4']);
  assert.deepEqual(brief(await run(root, goodMessage(newer))), []);
  stage(root, { 'a.txt': 'changed after verify:fast\n' });
  const report = await run(root);
  assert.deepEqual(brief(report), ['check:commit a.txt:1']);
  assert.match(report.findings[0]?.hint ?? '', new RegExp(`npm run verify:fast.*${FAST}`));
});

test('[check:commit] 对账：只暂存摘要范围之外的文件（tools/experiments/）或符号链接，不要求 verify 报告', async () => {
  const root = makeRepo('commit-outside', { 'a.txt': 'one\n' });
  stage(root, { 'tools/experiments/X0-09/a.mjs': 'export {};\n' });
  assert.deepEqual(brief(await run(root)), []);
  fs.symlinkSync('a.txt', path.join(root, 'link'));
  git(root, ['add', '--', 'link']);
  assert.deepEqual(brief(await run(root)), []);
});

test('[CR-21] 说明：写对的不报；首行太长报；验证里的 digest 不是对账那份的报；该有 digest 却没有也报；Merge 说明放行', async () => {
  const root = makeRepo('commit-message', { 'a.txt': 'one\n' });
  stage(root, { 'a.txt': 'ONE\n' });
  const digest = writeVerify(root);
  assert.deepEqual(brief(await run(root, goodMessage(digest))), []);
  assert.deepEqual(brief(await run(root, goodMessage(digest).replace('P1-03: 测试用的提交说明', `P1-03: ${'字'.repeat(70)}`))), ['CR-21 COMMIT_EDITMSG:1']);
  assert.deepEqual(brief(await run(root, goodMessage('deadbeef'))), ['check:commit COMMIT_EDITMSG:4']);
  assert.deepEqual(brief(await run(root, goodMessage(digest).replace(/；报告.*$/m, ''))), ['CR-21 COMMIT_EDITMSG:4']);
  assert.deepEqual(brief(await run(root, "Merge branch 'x' into y\n")), []);
});

test('[CR-21] git 正在合并时，只查路径：不要 verify 报告，说明也不查格式', async () => {
  const root = makeRepo('commit-merge', { 'a.txt': 'one\n' });
  stage(root, { 'a.txt': 'ONE\n', '.env.local': 'B=1\n' });
  fs.writeFileSync(path.join(root, '.git', 'MERGE_HEAD'), 'not-a-real-id\n');
  assert.deepEqual(brief(await run(root, '随便写的一行\n')), ['CR-14 .env.local:1']);
});

test('[CR-21] 命令行：--message 读说明文件，退出码 0、1、2；缺路径是脚本自己出错', async () => {
  const root = makeRepo('commit-cli', { 'a.txt': 'one\n' });
  stage(root, { 'a.txt': 'ONE\n' });
  const digest = writeVerify(root);
  const file = path.join(root, 'msg.txt');
  fs.writeFileSync(file, goodMessage(digest));
  const ok: string[] = [];
  assert.equal(await runCli(['--root', root, '--message', file], (line) => ok.push(line)), 0);
  assert.deepEqual(ok, ['CHECK commit PASS findings=0 allow_used=0']);
  fs.writeFileSync(file, '随便写的一行\n');
  const bad: string[] = [];
  assert.equal(await runCli(['--root', root, '--message', file], (line) => bad.push(line)), 1);
  assert.ok(bad.some((line) => line.startsWith('FAIL CR-21 msg.txt:1:1 ')));
  const noValue: string[] = [];
  assert.equal(await runCli(['--message'], (line) => noValue.push(line)), 2);
  assert.match(noValue[0] ?? '', /^ERROR --message 后面要有/);
});

test('[CR-17] 改了既有的测试、夹具、黄金文件，“测试改动”写“无”要报；写了原因、只是新增、删除既有的但写了原因，分别不报、不报、不报', async () => {
  const root = makeRepo('commit-tests', { 'packages/a/test/x.test.ts': 'a\n', 'fixtures/golden/1.events.jsonl': '{}\n', 'packages/a/src/x.ts': 'x\n' });
  stage(root, { 'packages/a/test/x.test.ts': 'changed\n', 'packages/a/test/new.test.ts': 'new\n' });
  const digest = writeVerify(root);
  assert.deepEqual(brief(await run(root, goodMessage(digest)), 'CR-17'), ['CR-17 COMMIT_EDITMSG:6']);
  assert.deepEqual(brief(await run(root, goodMessage(digest).replace('测试改动：无', '测试改动：期望的行数从 3 改成 4，因为多了一行表头')), 'CR-17'), []);
  const fresh = makeRepo('commit-tests-new', { 'a.txt': 'x\n' });
  stage(fresh, { 'packages/a/test/new.test.ts': 'new\n' });
  assert.deepEqual(brief(await run(fresh, goodMessage(writeVerify(fresh))), 'CR-17'), []);
  const removal = makeRepo('commit-tests-removal', { 'fixtures/golden/1.events.jsonl': '{}\n' });
  stage(removal, { 'fixtures/golden/1.events.jsonl': null });
  const gone = goodMessage(writeVerify(removal));
  assert.deepEqual(brief(await run(removal, gone), 'CR-17'), ['CR-17 COMMIT_EDITMSG:6']);
  assert.deepEqual(brief(await run(removal, gone.replace('测试改动：无', '测试改动：这个场景删了，改由 1-notes 覆盖')), 'CR-17'), []);
});

test('[CR-17] 改了既有的检查脚本、豁免清单要有“已获用户同意：<日期、一句话>”；新增的检查、open-items.json 不要', async () => {
  const root = makeRepo('commit-consent', { 'tools/check/old.ts': 'a\n', 'tools/check/open-items.json': '{}\n' });
  stage(root, { 'tools/check/old.ts': 'b\n' });
  const digest = writeVerify(root);
  assert.deepEqual(brief(await run(root, goodMessage(digest)), 'CR-17'), ['CR-17 COMMIT_EDITMSG:1']);
  assert.deepEqual(brief(await run(root, goodMessage(digest).replace('影响：无', '影响：无；已获用户同意：2026-11-12，用户说可以改这条规则')), 'CR-17'), []);
  assert.deepEqual(brief(await run(root, goodMessage(digest).replace('影响：无', '影响：无；已获架构师同意：2026-11-12，裁决 Z-216')), 'CR-17'), []);
  assert.deepEqual(brief(await run(root, goodMessage(digest).replace('影响：无', '影响：无；已获架构师同意：2026-11-12，口头说可以')), 'CR-17'), ['CR-17 COMMIT_EDITMSG:1']);
  const fresh = makeRepo('commit-consent-new', { 'tools/check/open-items.json': '{}\n' });
  stage(fresh, { 'tools/check/new.ts': 'a\n', 'tools/check/open-items.json': '{ "items": [] }\n' });
  assert.deepEqual(brief(await run(fresh, goodMessage(writeVerify(fresh))), 'CR-17'), []);
  const allow = makeRepo('commit-consent-allow', { 'a.txt': 'x\n' });
  stage(allow, { 'tools/check/allow/x.json': '{}\n' });
  assert.deepEqual(brief(await run(allow, goodMessage(writeVerify(allow))), 'CR-17'), ['CR-17 COMMIT_EDITMSG:1']);
});

test('[CR-20] 超过 12 个文件、400 行或 2 个包，要有“大改动：<理由>；已获架构师同意：<日期>，<编号>”（或已获用户同意：<日期、一句话>）；写“无”或没有同意都不行', async () => {
  const cases: [string, Record<string, string>][] = [
    ['files', Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`tools/t${i}.ts`, 'x\n']))],
    ['lines', { 'tools/big.ts': 'x\n'.repeat(401) }],
    ['packages', { 'packages/a/src/x.ts': 'x\n', 'packages/b/src/x.ts': 'x\n', 'packages/c/src/x.ts': 'x\n' }],
  ];
  for (const [label, files] of cases) {
    const root = makeRepo(`commit-size-${label}`, { 'a.txt': 'x\n' });
    stage(root, files);
    const message = goodMessage(writeVerify(root));
    assert.deepEqual(brief(await run(root, message), 'CR-20'), ['CR-20 COMMIT_EDITMSG:1'], label);
    const withLine = (line: string): string => message.replace('影响：无', `影响：无\n${line}`);
    assert.deepEqual(brief(await run(root, withLine('大改动：一次拆不开；已获用户同意：2026-11-12，用户同意这次的大小')), 'CR-20'), [], label);
    assert.deepEqual(brief(await run(root, withLine('大改动：一次拆不开；已获架构师同意：2026-11-12，裁决 Z-291')), 'CR-20'), [], label);
    assert.deepEqual(brief(await run(root, withLine('大改动：一次拆不开；已获架构师同意：2026-11-12，口头说可以')), 'CR-20'), ['CR-20 COMMIT_EDITMSG:6'], label);
    assert.deepEqual(brief(await run(root, withLine('大改动：一次拆不开')), 'CR-20'), ['CR-20 COMMIT_EDITMSG:6'], label);
    assert.deepEqual(brief(await run(root, withLine('大改动：无')), 'CR-20'), ['CR-20 COMMIT_EDITMSG:6'], label);
  }
});

test('[CR-20] 刚好在上限（12 个文件、400 行、2 个包）不报；夹具、黄金文件、锁文件、tools/experiments/ 里的不算', async () => {
  const edge = makeRepo('commit-size-edge', { 'a.txt': 'x\n' });
  stage(edge, { ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`tools/t${i}.ts`, 'x\n'])), 'packages/a/src/big.ts': 'x\n'.repeat(389) });
  assert.deepEqual(brief(await run(edge, goodMessage(writeVerify(edge))), 'CR-20'), []);
  const free = makeRepo('commit-size-free', { 'a.txt': 'x\n' });
  stage(free, {
    ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`tools/check/fixtures/f/${i}.ts`, 'x\n'.repeat(50)])),
    'package-lock.json': 'x\n'.repeat(999), 'fixtures/golden/a.jsonl': 'x\n'.repeat(999), 'tools/experiments/X0-01/a.mjs': 'x\n'.repeat(999),
  });
  assert.deepEqual(brief(await run(free, goodMessage(writeVerify(free))), 'CR-20'), []);
});
