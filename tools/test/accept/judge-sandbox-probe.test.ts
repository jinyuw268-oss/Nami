import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { judgeSandboxProbe } from '../../accept/judge/sandbox-probe.js';
import { itemProblems, loadItems } from '../../accept/loader.js';

const report = (results: unknown[]): string => JSON.stringify({ status: 'x', results });
const probe = (id: string, st: string, verdict: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, st, what: `说明 ${id}`, verdict, ...extra });

test('[ST-0.3][ST-0.4][ST-0.6] 这一组的探针都对（拦住或放行照期望，只记录的不算错）：通过', () => {
  const good = report([probe('a', 'ST-0.3', 'pass'), probe('b', 'ST-0.3', 'recorded'), probe('c', 'ST-0.4', 'fail')]);
  const judged = judgeSandboxProbe('ST-0.3', { code: 0, report: good, output: '' });
  assert.equal(judged.status, 'pass');
  assert.match(judged.notes.join(''), /ST-0\.3 的 2 条探针.*都对.*1 条只记录/);
});

test('[ST-0.3][ST-0.4][ST-0.6] 有没拦对的：不通过，逐条写出；有没跑的：没运行', () => {
  const failed = judgeSandboxProbe('ST-0.4', { code: 1, report: report([probe('w1', 'ST-0.4', 'pass'), probe('w2', 'ST-0.4', 'fail')]), output: '' });
  assert.deepEqual([failed.status, /w2（说明 w2）/.test(failed.notes.join(''))], ['fail', true]);
  const partial = judgeSandboxProbe('ST-0.6', { code: 3, report: report([probe('e1', 'ST-0.6', 'pass'), probe('e2', 'ST-0.6', 'not_run', { reason: '要应用拉起' })]), output: '' });
  assert.equal(partial.status, 'not_run');
  assert.match(partial.notes.join(''), /没运行完：ST-0\.6 有 1 条探针没跑：e2（说明 e2）：要应用拉起/);
});

test('[ST-0.3][ST-0.4][ST-0.6] 参数不对、没写出报告、报告读不了、没有这一组、口径不一致：都算没跑对，不当成通过', () => {
  const broken = (st: string, run: { code: number; report: string | undefined; output: string }): string => {
    const judged = judgeSandboxProbe(st, run);
    assert.equal(judged.status, 'fail');
    return judged.notes.join('');
  };
  assert.match(broken('ST-0.3', { code: 2, report: undefined, output: '要给 --st' }), /参数不对（退出码 2）：要给 --st/);
  assert.match(broken('ST-0.3', { code: 0, report: undefined, output: '' }), /没写出报告/);
  assert.match(broken('ST-0.3', { code: 0, report: '不是 JSON', output: '' }), /报告不是 JSON/);
  assert.match(broken('ST-0.3', { code: 0, report: report([probe('x', 'ST-0.4', 'pass')]), output: '' }), /报告里没有 ST-0\.3 的探针/);
  assert.match(broken('ST-0.3', { code: 1, report: report([probe('x', 'ST-0.3', 'pass')]), output: '' }), /口径不一致/);
  assert.match(broken('ST-0.3', { code: 0, report: report([probe('x', 'ST-0.3', 'maybe')]), output: '' }), /看不懂的结论/);
});

test('[ST-0.3][ST-0.4][ST-0.6] 阶段 0 的三个条目文件：形状合格、全自动、各自跑自己那一组探针', async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'accept', 'items');
  const items = (await loadItems(dir, 0)).filter((one) => one.stage === 0);
  assert.deepEqual(items.map((one) => one.id).sort(), ['ST-0.3', 'ST-0.4', 'ST-0.6']);
  for (const one of items) {
    assert.deepEqual(itemProblems(one, 0), [], one.id);
    assert.equal(one.kind, 'auto', one.id);
    assert.equal(one.negative, 'not_happened', one.id);
  }
});
