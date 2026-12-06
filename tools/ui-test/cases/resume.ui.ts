// 1-8 界面那一半的“继续”（12 第 4.5 节；07 第 12.2 节）：有 Agent 在工作时强杀、同一个目录重开（interrupt.ts）
// 在“等你处理”里点“继续”，任务接着做完，notes.txt 写出三行。
// “继续”发 task.resume，参数只有 { rootTaskId }（G2 的 resumeRoot；POST /tasks/{rootTaskId}/resume，请求体没有别的字段）。
// 验收 1-8 由 C 接。本文件不改验收条目，也不改 E2 的场景测试。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { processRegistry, tempDir } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { interruptedItem, startInterrupted } from '../interrupt.js';
import { testId, waitForTaskDone } from '../page.js';
import type { UiService } from '../service.js';

test('[1-8] 有 Agent 在工作时强杀、同一个目录重开：被中断的任务进“等你处理”，点“继续”接着做完', async () => {
  const dir = tempDir('ui-resume');
  const browser = await launchHeadless('resume');
  let service: UiService | undefined;
  try {
    const opened = await startInterrupted('resume', dir, browser);
    service = opened.service;
    await interruptedItem(opened.page).locator(testId('inbox.resume')).click();
    await waitForTaskDone(opened.page, 180_000);
    assert.equal(fs.readFileSync(path.join(opened.service.workspace, 'notes.txt'), 'utf8').split('\n').filter((line) => line !== '').length, 3);
  } finally {
    await browser.close();
    await service?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  processRegistry.assertAllExited();
});
