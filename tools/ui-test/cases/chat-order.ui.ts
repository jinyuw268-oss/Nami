// 1-1 界面那一半与 1-2（12 第 4.5 节；01 第 4.2 节；07 第 5.2、9.1 节；11 第 6.3 节项④）：脚本 1-notes（K 的 dev:service --model-script），
// 在“交代新任务”里写“在工作文件夹里新建 notes.txt，写入三行今天的待办”，文件生成、任务完成；对话视图里每一条的依据序号（chat.seq 标签，
// 那一条在执行记录里出现的位置）从上到下递增，顺序和记录一致；每个 tool.call_started 的 toolCallId 都在 chatEntries() 里，工具调用的条目数
// 和 tool.call_requested 一样多；任取 5 条，依据序号和当前状态的依据都在执行记录里找得到。界面不显示模型最后说的话，所以按任务完成等。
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
