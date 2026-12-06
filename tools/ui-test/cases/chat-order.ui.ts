// 1-1 Half of interfaces with 1-2 (12 sections 4.5; 01 sections 4.2; 07 sections 5.2, 9.1; 11 section 6.3 item 4: scripts 1-notes (K It's...dev:service --model-script),
// Write "New Job" in the Work Folder notes.txt, write to the to-do today in three rows, file generation, task accomplished; the base number for each article in the dialogue view (or the number of the file)chat.seq Label,
// (a) The location of the article in the performance record) is incrementally increased from top to bottom, in the same order and record; tool.call_started It's...toolCallId It's all there.chatEntries () In, number of entries called by tools
// and tool.call_requested As many; 5 articles, based on serial numbers and current status, are found in the execution record. The interface does not show the last words of the model, so the task is done and so on.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { chatEntriesInPage, eventsInPage, hasTestId, openLoggedIn, testId, waitForTaskDone, waitInPage } from '../page.js';
import { startUiService } from '../service.js';

const REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';
const SAMPLE = 5;

test('[1-1][1-2] 新建 notes.txt：文件生成；对话条目的顺序与执行记录一致；工具调用一条不少；任取 5 条都找得到记录', async () => {
  const service = await startUiService('notes', { script: '1-notes' });
  const browser = await launchHeadless('notes');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(REQUEST);
    await page.locator(testId('newtask.submit')).click();
    await waitInPage(page, '对话视图出现', hasTestId, { selector: testId('chat') });
    await waitForTaskDone(page);
    assert.equal(fs.readFileSync(path.join(service.workspace, 'notes.txt'), 'utf8').split('\n').filter((line) => line !== '').length, 3);

    const anchors = (await page.locator(testId('chat.seq')).allTextContents()).map((tag) => Number(/\d+/.exec(tag)?.[0] ?? Number.NaN));
    assert.ok(anchors.length >= 3 && anchors.every(Number.isInteger), `对话里每条都有依据序号：${anchors.join(' ')}`);
    assert.deepEqual(anchors, [...anchors].sort((a, b) => a - b), '对话条目从上到下按执行记录的先后排');

    const entries = await chatEntriesInPage(page);
    const started = await eventsInPage(page, { types: ['tool.call_started'] });
    const shown = new Set(entries.flatMap((entry) => (entry.toolCallId === undefined ? [] : [entry.toolCallId])));
    assert.deepEqual(started.map((event) => event.corr).filter((corr) => corr === undefined || !shown.has(corr)), [], '每个开始了的工具调用在对话里都有一条');
    const requested = await eventsInPage(page, { types: ['tool.call_requested'] });
    assert.equal(entries.filter((entry) => entry.kind === 'tool_call').length, requested.length, '工具调用的条目和请求一样多');

    const step = Math.max(1, Math.floor(entries.length / SAMPLE));
    const picked = entries.flatMap((entry, index) => (index % step === 0 ? [{ entry, anchor: anchors[index] }] : [])).slice(0, SAMPLE);
    const wanted = [...new Set(picked.flatMap(({ entry, anchor }) => [...entry.seqs, ...(anchor === undefined ? [] : [anchor])]))].sort((a, b) => a - b);
    const found = await eventsInPage(page, { seqs: wanted });
    assert.deepEqual(found.map((event) => event.seq).sort((a, b) => a - b), wanted, '抽到的条目，依据序号都要在执行记录里');
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
