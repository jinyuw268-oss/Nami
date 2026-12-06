// 1-3 Half of the interface (article 3 of the file development phase 1; section 4.5; section 7.2; D In the bulletin board at 22:20, the mix is broken, and the model connects are broken.
// The one on the interface.Agent Show error ( "model connection broken") and no more in the working. test process D a fake script-based response model HTTP Services (scripts) 1-notes),
// The first connection is forwarded as usual and the second one is not swallowed up; it is integrated into a service provider via the local interface (see para.secret.set → provider.save → models.setDefault,
// All of them are sent on page by page-based session) and then they're sent on "New Job." Decision: Second connection swallowed up in 35 seconds, show the status exported.Agent And the activity becomes error;
// And then, in 10 seconds, no frame returned to work.tools/accept/judge/network-cut.ts (C. The state of export is shown B4 It's...deriveDisplay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeSecret, processRegistry, SCRIPTED_HTTP_SLOT, scriptedHttpConfig, startFaultProxy, startScriptedServer } from '@product/testkit';
import { systemSources } from '@product/service';
import { repoRoot } from '../../check/lib/files.js';
import { loadModelScript } from '../../model-scripts/load.js';
import { launchHeadless } from '../browser.js';
import { commandInPage, hasTestId, openLoggedIn, testId, waitInPage, type ProbeFrameView, type ProbeGlobal } from '../page.js';
import { startUiService } from '../service.js';

const ERROR_WITHIN_MS = 35_000;
const QUIET_MS = 10_000;
const REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';
const WORKING: readonly string[] = ['working', 'running_tool', 'awaiting_approval', 'awaiting_model', 'streaming'];

/** It's a frame in the page, and it's a frame until there's a frame.Agent The event is...error Back to that frame.*/
async function firstError(arg: { readonly timeoutMs: number }): Promise<ProbeFrameView> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出（地址片段没带 probe=1？）');
  let frame = probe.current() ?? await probe.next(0, arg.timeoutMs);
  while (!frame.agents.some((agent) => agent.activity === 'error')) frame = await probe.next(frame.frameId, arg.timeoutMs);
  return frame;
}

/** From afterFrameId Rise quietMs It's a frame that's painted. It's a frame that's been wrong.Agent Did you go back to work; went back to the frame of work, nothing.null. */
async function workingAgain(arg: { readonly afterFrameId: number; readonly agentIds: readonly string[]; readonly kinds: readonly string[]; readonly quietMs: number }): Promise<string | null> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出');
  const deadline = performance.now() + arg.quietMs;
  let after = arg.afterFrameId;
  while (performance.now() < deadline) {
    let frame: ProbeFrameView;
    try {
      frame = await probe.next(after, Math.max(1, deadline - performance.now()));
    } catch {
      // Expected failure: no new frame at point, which means the picture hasn't changed.
      return null;
    }
    const back = frame.agents.find((agent) => arg.agentIds.includes(agent.agentId) && arg.kinds.includes(agent.activity));
    if (back !== undefined) return back.activity;
    after = frame.frameId;
  }
  return null;
}

test('[1-3] 模型连接中途断掉：35 秒内那个 Agent 显示出错，之后不再显示在工作', async () => {
  const service = await startUiService('network-cut');
  const script = loadModelScript(repoRoot, '1-notes', { WS: service.workspace });
  const server = await startScriptedServer({ script, clock: systemSources.clock });
  const proxy = await startFaultProxy({ target: { port: server.port }, faults: [{ kind: 'pass' }, { kind: 'blackhole' }], clock: systemSources.clock });
  const browser = await launchHeadless('network-cut');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    // providerId In the path, the request is then sent back to the same name segment 422 (accurate client-end-out, as it is).
    const { providerId, ...config } = scriptedHttpConfig(script, proxy.url, { timeouts: { connectMs: 30_000, firstOutputMs: 30_000, noResponseMs: 30_000 } });
    assert.equal(await commandInPage(page, { method: 'PUT', path: `/secrets/${SCRIPTED_HTTP_SLOT}`, body: { value: fakeSecret('network-cut') }, key: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FA1' }), 200, 'secret.set');
    assert.equal(await commandInPage(page, { method: 'PUT', path: `/providers/${providerId}`, body: config, key: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FA2' }), 200, 'provider.save');
    assert.equal(await commandInPage(page, { method: 'PUT', path: '/models/default', body: { modelRef: { providerId, modelId: 'solo' } }, key: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FA3' }), 200, 'models.setDefault');
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(REQUEST);
    await page.locator(testId('newtask.submit')).click();
    await proxy.received(1, 1);
    const swallowedAt = await page.evaluate(() => performance.timeOrigin + performance.now());
    const frame = await page.evaluate(firstError, { timeoutMs: ERROR_WITHIN_MS + 5_000 });
    assert.ok(frame.wallAt - swallowedAt <= ERROR_WITHIN_MS, `第二次连接被吞以后 ${Math.round(frame.wallAt - swallowedAt)} 毫秒才显示出错，要不超过 ${ERROR_WITHIN_MS}`);
    const failed = frame.agents.filter((agent) => agent.activity === 'error').map((agent) => agent.agentId);
    assert.deepEqual(frame.agents.filter((agent) => agent.activity === 'error').map((agent) => agent.display?.summary), ['模型连接中断'], '出错的摘要是“模型连接中断”');
    assert.equal(await page.evaluate(workingAgain, { afterFrameId: frame.frameId, agentIds: failed, kinds: WORKING, quietMs: QUIET_MS }), null, '出错以后不该再显示在工作');
    assert.deepEqual(server.violations, [], '脚本自己的错要为空');
  } finally {
    await browser.close();
    await proxy.close();
    await server.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
