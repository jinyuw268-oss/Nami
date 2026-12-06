// 任务视图的界面用例共用的几步：页面里用自己的会话建临时组队任务、确认第一版方案、打开任务视图。
// 交代新任务的表单还只放开“交给某个 Agent”（07 第 5.4 节），场景要的是 adhoc，所以这里走 task.create，不点那个置灰的选项。
import { makeId, type TaskId } from '@product/protocol';
import type { Page } from 'playwright-core';
import { commandResultInPage, hasTestId, testId, waitForProposed, waitInPage } from './page.js';

const random = { next: (): number => Math.random() };

function commandKey(): string {
  return makeId('cmd', Date.now(), random);
}

/** 第一次打开的安全说明不挡操作；收起来，免得挡住下面的按钮。 */
export async function dismissIntro(page: Page): Promise<void> {
  const button = page.locator(testId('safety-intro.dismiss'));
  if (await button.count() > 0) await button.click();
}

/** 建一个临时组队根任务，交回客户端生成的任务标识。 */
export async function createAdhoc(page: Page, workspace: string, request: string): Promise<TaskId> {
  const taskId = makeId('tsk', Date.now(), random);
  const result = await commandResultInPage(page, {
    method: 'POST', path: '/tasks', key: commandKey(),
    body: { taskId, request, workspace, mode: { kind: 'adhoc' } },
  });
  if (result.status !== 200) throw new Error(`task.create 回 ${result.status}：${result.detail}`);
  return taskId;
}

/** 等主管拟出方案，按记录里的修订号确认。 */
export async function confirmFirstPlan(page: Page): Promise<string> {
  const proposed = await waitForProposed(page);
  const result = await commandResultInPage(page, {
    method: 'POST', path: `/plans/${proposed.planId}/confirm`, key: commandKey(),
    body: { revision: proposed.revision },
  });
  if (result.status !== 200) throw new Error(`plan.confirm 回 ${result.status}：${result.detail}`);
  return proposed.planId;
}

/** 顶栏切到任务视图（按钮文字照 texts.ts 的 viewTasks）。 */
export async function openTasks(page: Page): Promise<void> {
  await page.locator(`${testId('view-tabs')} button`).filter({ hasText: '任务' }).click();
  await waitInPage(page, '任务视图', hasTestId, { selector: testId('task.board') });
}
