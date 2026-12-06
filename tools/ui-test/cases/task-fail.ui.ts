// 2-6 Half of interface (12 sections 5.5; 7.2): script 2-fail The submodels go.HTTP Get in front.FaultProxy blackhole,
// Timeout is the same as non-retest and scene. After the ultimate failure, the timeout is set to add a task view of five seconds to mark this card red and not count as finished.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import { makeId } from '@product/protocol';
import { systemSources } from '@product/service';
import {
  fakeSecret, processRegistry, SCRIPTED_HTTP_SLOT, scriptedHttpConfig, startFaultProxy, startScriptedServer,
} from '@product/testkit';
import { repoRoot } from '../../check/lib/files.js';
import { loadModelScript } from '../../model-scripts/load.js';
import { FAIL_REQUEST, FAIL_TIMEOUT_MS, FAIL_WINDOW_MS } from '../../scenarios/2-fail.js';
import { launchHeadless } from '../browser.js';
import { commandInPage, eventDataInPage, openLoggedIn, testId } from '../page.js';
import { startUiService } from '../service.js';
import { confirmFirstPlan, createAdhoc, dismissIntro, openTasks } from '../task-flow.js';

const NO_RETRY = {
  network: { max: 0, delaysMs: [] }, network_after_output: { max: 0, delaysMs: [] },
  rate_limit: { max: 0, delaysMs: [] }, overloaded: { max: 0, delaysMs: [] }, jitterPermille: 0, maxServerWaitMs: 0,
};

function commandKey(): string {
  return makeId('cmd', Date.now(), { next: () => Math.random() });
}

/** From seeing the ultimate failure to the red mark of the card, the final failure is willRetry It's not true.model.call_failed Yes.*/
async function redAfterFinalFailure(page: Page): Promise<{ lagMs: number; taskId: string; kind: string }> {
  const deadline = Date.now() + 60_000;
  let failSeenAt: number | undefined;
  let kind = '';
  while (Date.now() < deadline) {
    if (failSeenAt === undefined) {
      const failed = await eventDataInPage(page, { types: ['model.call_failed'] });
      const final = [...failed].reverse().find((event) => event.data['willRetry'] !== true);
      if (final !== undefined) {
        failSeenAt = Date.now();
        kind = typeof final.data['kind'] === 'string' ? final.data['kind'] : '';
      }
    }
    const card = page.locator(`${testId('task.card')}[data-status="failed"]`);
    if (failSeenAt !== undefined && await card.count() > 0) {
      const taskId = await card.first().getAttribute('data-task');
      if (taskId === null) throw new Error('失败卡片没有任务标识');
      return { lagMs: Date.now() - failSeenAt, taskId, kind };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('60 秒内没有看到最终失败之后的标红卡片');
}

test('[2-6] 子模型被吞掉后，时限内任务视图标红，不算完成', async () => {
  const service = await startUiService('fail', { script: '2-fail' });
  const script = loadModelScript(repoRoot, '2-fail', { WS: service.workspace });
  const server = await startScriptedServer({ script, clock: systemSources.clock });
  const proxy = await startFaultProxy({ target: { port: server.port }, faults: [{ kind: 'blackhole' }], clock: systemSources.clock });
  const browser = await launchHeadless('fail');
  try {
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    const { providerId, ...config } = scriptedHttpConfig(script, proxy.url, {
      timeouts: { connectMs: FAIL_TIMEOUT_MS, firstOutputMs: FAIL_TIMEOUT_MS, noResponseMs: FAIL_TIMEOUT_MS },
      retry: NO_RETRY,
    });
    assert.equal(await commandInPage(page, { method: 'PUT', path: `/secrets/${SCRIPTED_HTTP_SLOT}`, body: { value: fakeSecret('task-fail') }, key: commandKey() }), 200, 'secret.set');
    assert.equal(await commandInPage(page, { method: 'PUT', path: `/providers/${providerId}`, body: config, key: commandKey() }), 200, 'provider.save');
    await createAdhoc(page, service.workspace, FAIL_REQUEST);
    await confirmFirstPlan(page);
    await openTasks(page);
    const turned = await redAfterFinalFailure(page);
    assert.ok(turned.kind === 'timeout' || turned.kind === 'network', `最终失败种类是 ${turned.kind}，要是 timeout 或 network`);
    assert.ok(turned.lagMs <= FAIL_WINDOW_MS, `标红距最终失败 ${turned.lagMs} 毫秒，超过判定窗 ${FAIL_WINDOW_MS}`);
    const card = page.locator(`${testId('task.card')}[data-task="${turned.taskId}"]`);
    assert.match(await card.getAttribute('class') ?? '', /c-task-card--failed/, '失败卡片要标红');
    const completed = await eventDataInPage(page, { types: ['task.completed'] });
    assert.equal(completed.some((event) => event.data['taskId'] === turned.taskId), false, '失败回传不应算完成');
    assert.equal(proxy.connections.some((connection) => connection.fault === 'blackhole' && connection.fromClient > 0), true, 'FaultProxy 要吃到子模型请求');
    assert.deepEqual(server.violations, [], '脚本自己的错要为空');
  } finally {
    await browser.close();
    await proxy.close();
    await server.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
