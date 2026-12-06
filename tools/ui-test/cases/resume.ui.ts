// 1-8 Half of the interface "continue" (12 sections 4.5; 07 section 12.2): Yes Agent Kill strongly while working, reopen the same directory (interrupt.ts)
// "Wait for your part" goes on, and the mission goes on.notes.txt Write three lines.
// Keep going.task.resume, argument only {)rootTaskId }(G2 It's...resumeRoot; POST /tasks/{rootTaskId}/resume, the request body has no fields.
// Receiving and Inspection 1-8 by C Answer. This document does not change the receipt and inspection entries.E2 The scenery test.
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
