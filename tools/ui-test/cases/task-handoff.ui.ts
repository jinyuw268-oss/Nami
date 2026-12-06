// 2-4 Half of interface (12 sections 5.5; 07 sections 6.2, 6.3): scripts 2-handoff, open the task view when you confirm the project on the page.
// Any handover indicating who gave it to whom and the output name; output markers on point and in the record handoff.delivered, artifact.recorded The document is the original.
// The submission card says who sent it and who sent it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { HANDOFF_REQUEST } from '../../scenarios/2-handoff.js';
import { launchHeadless } from '../browser.js';
import { eventDataInPage, openLoggedIn, testId, textOf } from '../page.js';
import { startUiService } from '../service.js';
import { confirmFirstPlan, createAdhoc, dismissIntro, openTasks } from '../task-flow.js';

const ARTIFACT = /art_[0-9A-HJKMNP-TV-Z]{26}/;

test('[2-4] 任务视图：甲交给丙并标产出名，点开的产出与记录一致，卡片写明派出和回给', async () => {
  const service = await startUiService('handoff', { script: '2-handoff' });
  const browser = await launchHeadless('handoff');
  try {
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    await createAdhoc(page, service.workspace, HANDOFF_REQUEST);
    await confirmFirstPlan(page);
    await openTasks(page);
    const edge = page.locator(testId('task.edge')).filter({ hasText: '甲' }).filter({ hasText: '丙' }).filter({ hasText: '甲产出' });
    await edge.waitFor({ timeout: 120_000 });
    assert.equal(await edge.count(), 1, '要有一条甲 → 丙、标着甲产出的交接');
    await edge.click();
    const detail = await textOf(page, 'task.edge.detail');
    const artifactId = ARTIFACT.exec(detail ?? '')?.[0];
    assert.ok(artifactId !== undefined, `点开要见到产出标识，实际：${detail ?? '没有'}`);

    const handoffs = await eventDataInPage(page, { types: ['handoff.delivered'] });
    const matched = handoffs.find((event) => Array.isArray(event.data['artifacts']) && event.data['artifacts'].includes(artifactId));
    assert.ok(matched !== undefined, '点开的产出标识要在 handoff.delivered 里');
    const recorded = (await eventDataInPage(page, { types: ['artifact.recorded'] })).find((event) => event.data['artifactId'] === artifactId);
    assert.ok(recorded !== undefined, '点开的产出要有 artifact.recorded');
    const filePath = recorded.data['path'];
    if (typeof filePath !== 'string') assert.fail('artifact.recorded 要带文件路径');
    const full = path.isAbsolute(filePath) ? filePath : path.join(service.workspace, filePath);
    assert.equal(fs.readFileSync(full, 'utf8'), 'handoff-a\n', '点开的产出对应的文件就是交接的原文');

    const card = page.locator(testId('task.card')).filter({ hasText: '写甲' });
    const dispatch = await card.locator(testId('task.dispatch')).innerText();
    assert.match(dispatch, /派出：/, '卡片要写明由谁派出');
    assert.match(dispatch, /回给：/, '卡片要写明交回给谁');
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
