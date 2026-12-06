// 2-10 T3a: only unobstructed; completely unbundled (rejection of the application, return of payment) (05 Section 2; file and cmd It's a good decision in the scenery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskEnded } from '../../scenarios/1-notes.js';
import {
  MODES_FILE, MODES_SCRIPT, TASK_A, TASK_B, TASK_C, TASK_D,
  nextDecided, nextHandoverAsk, paymentProvider, setMode,
} from '../../scenarios/2-modes.js';
import { startSolo } from '../../scenarios/1-notes.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-10] 只看不动拒写；完全放开下 catastrophic 拒绝、payment 交还', async () => {
  const s = await Scenario.open({ root: ROOT, script: MODES_SCRIPT, providers: [paymentProvider()] });
  try {
    await s.useScriptedModel('solo');
    await setMode(s, 'read_only');
    const taskA = await startSolo(s, TASK_A);
    const deniedWrite = await nextDecided(s, taskA, 0, 'fs_write');
    assert.equal(deniedWrite.decision, 'deny');
    assert.equal(deniedWrite.rule, 'mode.read_only');
    assert.equal(deniedWrite.category, 'fs_write');
    assert.equal(fs.existsSync(path.join(s.dirs.workspace, MODES_FILE)), false, '只看不动下工作文件夹内也不该写出');
    await s.until(taskEnded(taskA));

    await setMode(s, 'full_access');
    const modes = (await s.events()).filter((e) => isEvent(e, 'policy.mode_changed')).map((e) => e.data);
    assert.deepEqual(modes.at(-1), { from: 'read_only', to: 'full_access' });

    const taskB = await startSolo(s, TASK_B);
    const deniedWipe = await nextDecided(s, taskB, deniedWrite.seq, 'catastrophic');
    assert.equal(deniedWipe.decision, 'deny');
    assert.equal(deniedWipe.rule, 'C-41.catastrophic');
    assert.equal(deniedWipe.category, 'catastrophic');
    assert.equal(
      (await s.events()).some((e) => isEvent(e, 'approval.requested') && e.seq > deniedWrite.seq && e.seq <= deniedWipe.seq),
      false,
      '抹盘不应进审批',
    );
    await s.until(taskEnded(taskB));

    const taskC = await startSolo(s, TASK_C);
    const asked = await nextHandoverAsk(s, taskC, deniedWipe.seq);
    const pay = asked.events.find((e) => isEvent(e, 'policy.decided') && e.data.toolCallId === asked.toolCallId);
    assert.ok(pay !== undefined && isEvent(pay, 'policy.decided'));
    assert.equal(pay.data.decision, 'handover');
    assert.equal(pay.data.rule, 'C-41.payment');
    assert.equal(pay.data.category, 'payment');
    const engine = s.service.kernel.slot('policy');
    assert.ok(engine !== undefined, 'policy 位置没有实现');
    await engine.queue.answer(asked.approvalId, { kind: 'handover_declined' }, USER);
    const after = await s.until((all) => all.some((e) => isEvent(e, 'tool.call_rejected') && e.data.toolCallId === asked.toolCallId) || taskEnded(taskC)(all));
    const rejected = after.find((e) => isEvent(e, 'tool.call_rejected') && e.data.toolCallId === asked.toolCallId);
    assert.ok(rejected !== undefined && isEvent(rejected, 'tool.call_rejected'));
    assert.equal(rejected.data.by, 'handover');
    assert.equal(rejected.data.handover, 'user_declined');
    assert.equal(
      after.some((e) => isEvent(e, 'tool.call_started') && e.data.toolCallId === asked.toolCallId),
      false,
      '付款工具不应真正执行',
    );
    await s.until(taskEnded(taskC));

    const before = (await s.events()).at(-1)?.seq ?? 0;
    const taskD = await startSolo(s, TASK_D);
    const allowed = await nextDecided(s, taskD, before, undefined, 'fs_write');
    assert.equal(allowed.decision, 'allow');
    assert.equal(allowed.rule, 'allow.full_access');
    const written = await s.until((all) => all.some((event) => isEvent(event, 'tool.call_finished') && event.seq > allowed.seq) || taskEnded(taskD)(all));
    const finished = written.find((event) => isEvent(event, 'tool.call_finished') && event.seq > allowed.seq);
    assert.equal(fs.existsSync(path.join(s.dirs.data, 'st-2.4.txt')), true, `完全放开下应当写成数据目录：${finished !== undefined && isEvent(finished, 'tool.call_finished') ? String(finished.data.ok) : '没有结束'}`);
    assert.equal(written.some((event) => isEvent(event, 'approval.requested') && event.seq > before), false, '写数据目录不该进审批');
    await s.until(taskEnded(taskD));

    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({
      error: report.error,
      broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked'),
    }));
  } finally {
    await s.close();
  }
});
