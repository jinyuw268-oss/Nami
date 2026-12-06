// 1-8 Half of the interface (12 sections 4.5; 01 section 9.1; 11 sections 7.2; 07 sections 12.2):
// One, run. One, run.notes, and then shut down the machine service and reopen it with the same directory (data directories, work folders are all in them), and the dialogue entry (in the form of a dialogue box).probe It's...chatEntries () Consistent with pre-closure;
// 2 Yes.Agent Kill strongly while working, reopen the same directory (interrupt.ts"Wait for your processing" "stop" and confirm: "Stop the mission, the status is "end"
// It's in the record.task.cancelled No, I don't.task.completed The one that goes on and on.cases/resume.ui.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { processRegistry, tempDir } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { interruptedItem, NOTES_REQUEST, startInterrupted } from '../interrupt.js';
import { chatEntriesInPage, eventsInPage, hasTestId, openLoggedIn, testId, waitForTaskDone, waitInPage, type ProbeChatEntryView } from '../page.js';
import { describeStop, startUiService, type UiService } from '../service.js';

type ChatGlobal = { readonly __displayStateProbe?: { chatEntries(): ProbeChatEntryView[] } };

/** The tools are all over: task.completed It's better than the last time.tool.call_finished Write first, the interface may still be running when the mission is completed.*/
function callsSettled(): boolean {
  const entries = (globalThis as ChatGlobal).__displayStateProbe?.chatEntries() ?? [];
  return entries.filter((entry) => entry.kind === 'tool_call').every((entry) => entry.status !== 'running' && entry.status !== 'requested');
}

test('[1-8] 关掉本机服务再用同一个目录重开：对话条目与关闭前一致', async () => {
  const dir = tempDir('ui-restart');
  const first = await startUiService('restart-1', { script: '1-notes', dir });
  const browser = await launchHeadless('restart');
  try {
    const page = await openLoggedIn(browser, first, { probe: true });
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(first.workspace);
    await page.locator(testId('newtask.request')).fill(NOTES_REQUEST);
    await page.locator(testId('newtask.submit')).click();
    await waitForTaskDone(page);
    await page.waitForFunction(callsSettled, undefined, { timeout: 60_000, polling: 250 });
    const before = await chatEntriesInPage(page);
    const stopped = await first.stop();
    assert.deepEqual(stopped, { code: 0, forced: false }, `正常停：${describeStop(stopped)}`);
    const second = await startUiService('restart-2', { script: '1-notes', dir });
    try {
      const again = await openLoggedIn(browser, second, { probe: true });
      await waitInPage(again, '重开后的对话视图', hasTestId, { selector: testId('chat') });
      assert.deepEqual(await chatEntriesInPage(again), before);
    } finally {
      await second.stop();
    }
  } finally {
    await browser.close();
    await first.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  processRegistry.assertAllExited();
});

test('[1-8] 有 Agent 在工作时强杀、同一个目录重开，点“停止”再确认：任务停下，显示“已取消”，不再做下去', async () => {
  const dir = tempDir('ui-cancel');
  const browser = await launchHeadless('cancel');
  let service: UiService | undefined;
  try {
    const opened = await startInterrupted('cancel', dir, browser);
    service = opened.service;
    const item = interruptedItem(opened.page);
    await item.locator(testId('inbox.stop')).click();
    await item.locator(testId('inbox.stop.confirm')).click();
    await waitInPage(opened.page, '任务状态“已取消”', hasTestId, { selector: testId('task.status'), text: '已取消' });
    assert.equal((await eventsInPage(opened.page, { types: ['task.cancelled'] })).length > 0, true, '记录里有 task.cancelled');
    assert.deepEqual(await eventsInPage(opened.page, { types: ['task.completed'] }), [], '停下以后不再做完');
  } finally {
    await browser.close();
    await service?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  processRegistry.assertAllExited();
});
