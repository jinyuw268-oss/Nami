// 2-20 界面那一半（12 第 5.5 节；01 第 7.3 节）：子模型调用进行中时在任务视图点暂停。
// 显示活动变成等你决定、原因是 paused。审批卡片上的作废字样归审批卡片（P2-14），记录那一半已经核对作废。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { openLoggedIn, testId } from '../page.js';
import { startUiService } from '../service.js';
import { confirmFirstPlan, createAdhoc, dismissIntro, openTasks } from '../task-flow.js';

const REQUEST = '写甲；模型调用进行中时暂停';

async function agentActivities(page: Page): Promise<{ activity: string; kind?: string; reason?: string }[]> {
  return page.evaluate(() => {
    const probe = (globalThis as { __displayStateProbe?: { current(): { agents: { activity: string; display?: { kind?: string; on?: { kind?: string; reason?: string }[] } }[] } | null } }).__displayStateProbe;
    const frame = probe?.current();
    if (frame === undefined || frame === null) return [];
    return frame.agents.map((agent) => ({
      activity: agent.activity,
      ...(agent.display?.kind === undefined ? {} : { kind: agent.display.kind }),
      ...(agent.display?.on?.[0]?.reason === undefined ? {} : { reason: agent.display.on[0].reason }),
    }));
  });
}

test('[2-20] 点暂停后，显示活动是等你决定且原因是 paused', async () => {
  const service = await startUiService('pause', { script: '2-pause-ui' });
  const browser = await launchHeadless('pause');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await dismissIntro(page);
    await createAdhoc(page, service.workspace, REQUEST);
    await confirmFirstPlan(page);
    await openTasks(page);
    const workDeadline = Date.now() + 30_000;
    let working = false;
    while (Date.now() < workDeadline) {
      const activities = await agentActivities(page);
      working = activities.some((agent) => agent.activity === 'awaiting_model' || agent.activity === 'streaming' || agent.activity === 'running_tool');
      if (working) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(working, true, '暂停前要有 Agent 正在做');
    await page.locator(testId('task.pause')).click();
    const pauseDeadline = Date.now() + 20_000;
    let paused = false;
    while (Date.now() < pauseDeadline) {
      const activities = await agentActivities(page);
      paused = activities.some((agent) => agent.kind === 'waiting' && agent.reason === 'paused');
      if (paused) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(paused, true, '要点暂停后出现 user_decision(paused)');
    assert.match(await page.locator(testId('task.root.status')).innerText(), /已暂停/);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
