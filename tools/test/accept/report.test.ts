import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ManualAnswers } from '../../accept/answers.js';
import { applyAnswersToReport, buildReport, renderMarkdown, type ReportInput } from '../../accept/report.js';
import type { ItemRun } from '../../accept/run.js';
import type { AcceptanceItem, ItemResult, ItemStatus } from '../../accept/types.js';

function run(id: string, stage: number, status: ItemStatus, extra: Partial<AcceptanceItem> = {}, notes: string[] = []): ItemRun {
  const item: AcceptanceItem = { id, stage, title: `条目 ${id} 的原话`, source: `立项 ${id}`, kind: 'auto', needs: [], verdictBy: ['journal'], ...extra };
  const result: ItemResult = { status, evidence: status === 'fail' ? [{ label: '记录导出', path: `out/acceptance/r1/${id}/records.json` }] : [], notes, startedAt: 1, finishedAt: 2 };
  return { item, result };
}

function input(runs: ItemRun[], extra: Partial<ReportInput> = {}): ReportInput {
  return {
    run: '20261111-190000-123', stage: 1, profile: 'local', commit: 'abc1234', dirty: false, digest: 'd'.repeat(64),
    toolchain: { node: 'v26.13.0', electron: '45.2.3', typescript: '6.0.3', os: 'darwin 25.2.0' },
    openItems: [], changedTests: [], runs, ...extra,
  };
}

const manual = { kind: 'manual' as const, verdictBy: ['human' as const], manual: { prepare: [], steps: [{ do: 'd', expect: 'e' }], pass: 'p', evidence: [] } };

test('accept 报告：只有全部通过、没有等你判定、工作树干净、至少有一条，才算阶段通过', () => {
  assert.equal(buildReport(input([run('1-1', 1, 'pass'), run('1-2', 1, 'pass')])).summary.accepted, true);
  assert.equal(buildReport(input([run('1-1', 1, 'pass'), run('1-2', 1, 'fail')])).summary.accepted, false);
  assert.equal(buildReport(input([run('1-1', 1, 'pass'), run('1-2', 1, 'not_run')])).summary.accepted, false);
  assert.equal(buildReport(input([run('1-1', 1, 'pass'), run('1-2', 1, 'pending_user', manual)])).summary.accepted, false);
  assert.equal(buildReport(input([run('1-1', 1, 'pass')], { dirty: true })).summary.accepted, false);
  assert.equal(buildReport(input([])).summary.accepted, false);
  const counts = buildReport(input([run('1-1', 1, 'pass'), run('1-2', 1, 'fail'), run('1-3', 1, 'not_run'), run('1-4', 1, 'pending_user', manual)])).summary;
  assert.deepEqual({ pass: counts.pass, fail: counts.fail, not_run: counts.not_run, pending_user: counts.pending_user }, { pass: 1, fail: 1, not_run: 1, pending_user: 1 });
});

test('accept 报告：之前阶段的条目算回归，列出失败的；每项带重现命令', () => {
  const report = buildReport(input([run('0-1', 0, 'pass'), run('0-2', 0, 'fail'), run('1-1', 1, 'pass')]));
  assert.deepEqual(report.regression, { stages: [0], items: 2, failed: ['0-2'] });
  assert.equal(report.items.find((item) => item.id === '1-1')?.reproduce, 'npm run accept -- --stage 1 --item 1-1');
  assert.equal(report.version, 1);
  assert.equal(report.digest.length, 64);
});

test('accept 报告 Markdown：结论在最前，未通过的项在等你判定之前、之前是概览表；工作树不干净第二行标出', () => {
  const runs = [
    run('1-1', 1, 'pass'),
    run('1-3', 1, 'fail', { negative: 'failure_visible' }, ['期望：35 秒内显示出错', '实际：一直显示工作中']),
    run('1-4', 1, 'pending_user', manual),
    run('1-5', 1, 'not_run', { negative: 'not_happened' }, ['缺条件：real_model']),
  ];
  const text = renderMarkdown(buildReport(input(runs, { dirty: true })));
  const lines = text.split('\n');
  assert.equal(lines[0], '# 验收报告：阶段 1 · 2026-11-11 · 提交 abc1234 · 运行 20261111-190000-123');
  assert.equal(lines[1], '结论：未通过');
  assert.match(lines[2] ?? '', /工作树不干净.*不能当验收证据/);
  const at = (heading: string): number => text.indexOf(`## ${heading}`);
  assert.ok(at('未通过的项') > 0 && at('未通过的项') < at('等你判定的人工项'));
  assert.ok(at('等你判定的人工项') < at('概览表'));
  assert.ok(at('概览表') < at('回归') && at('回归') < at('反面检查摘要') && at('反面检查摘要') < at('画面与记录一致'));
  assert.ok(at('画面与记录一致') < at('不变量') && at('不变量') < at('未结条目与既有测试的改动') && at('未结条目与既有测试的改动') < at('环境与版本'));
  const failed = text.slice(at('未通过的项'), at('等你判定的人工项'));
  assert.match(failed, /1-3/);
  assert.match(failed, /实际：一直显示工作中/);
  assert.match(failed, /out\/acceptance\/r1\/1-3\/records\.json/);
  assert.match(failed, /npm run accept -- --stage 1 --item 1-3/);
  assert.match(text.slice(at('等你判定的人工项'), at('概览表')), /tools\/accept\/items\/stage-1\/1-4\.ts/);
  assert.match(text.slice(at('概览表')), /\| 1-1 \| 条目 1-1 的原话 \| auto \| — \| 通过 \|/);
});

test('accept 报告 Markdown：结论三种写法——通过、未通过、还有 M 项等你判定', () => {
  const head = (runs: ItemRun[]): string => renderMarkdown(buildReport(input(runs))).split('\n')[1] ?? '';
  assert.equal(head([run('1-1', 1, 'pass')]), '结论：通过');
  assert.equal(head([run('1-1', 1, 'fail')]), '结论：未通过');
  assert.equal(head([run('1-1', 1, 'pass'), run('1-2', 1, 'pending_user', manual), run('1-3', 1, 'pending_user', manual)]), '结论：还有 2 项等你判定');
  assert.equal(head([]), '结论：未通过');
});

test('accept 报告 Markdown：反面检查三类各几条、各通过几条', () => {
  const text = renderMarkdown(buildReport(input([
    run('1-3', 1, 'pass', { negative: 'failure_visible' }), run('1-4', 1, 'fail', { negative: 'failure_visible' }),
    run('1-5', 1, 'pass', { negative: 'not_happened' }), run('1-1', 1, 'pass'),
  ])));
  const section = text.slice(text.indexOf('## 反面检查摘要'), text.indexOf('## 画面与记录一致'));
  assert.match(section, /失败如实显示：2 条，通过 1 条/);
  assert.match(section, /没事件就没变化：0 条，通过 0 条/);
  assert.match(section, /未批准的没发生：1 条，通过 1 条/);
});

test('accept 报告：人工回答落到等你判定的条目上，摘要和结论跟着变；没回答的保持等你判定，已有结果的不改', () => {
  const report = buildReport(input([run('0-1', 0, 'fail'), run('1-1', 1, 'pass'), run('1-4', 1, 'pending_user', manual), run('1-5', 1, 'pending_user', manual)]));
  const answers: ManualAnswers = { version: 1, answers: { '1-4': { verdict: 'pass', note: '亲眼看到了', answeredAt: 5 }, '1-1': { verdict: 'fail', note: '想改掉通过的', answeredAt: 5 } } };
  const next = applyAnswersToReport(report, answers);
  assert.deepEqual(next.items.map((item) => item.status), ['fail', 'pass', 'pass', 'pending_user']);
  assert.equal(next.summary.pending_user, 1);
  assert.match(next.details.find((detail) => detail.id === '1-4')?.notes.join('；') ?? '', /亲眼看到了/);
  assert.deepEqual(next.regression.failed, ['0-1']);
  const done = applyAnswersToReport(buildReport(input([run('1-1', 1, 'pass'), run('1-4', 1, 'pending_user', manual)])), { version: 1, answers: { '1-4': { verdict: 'pass', note: '看到了', answeredAt: 5 } } });
  assert.equal(done.summary.accepted, true);
  assert.equal(renderMarkdown(done).split('\n')[1], '结论：通过');
  assert.equal(report.items[2]?.status, 'pending_user');
});
