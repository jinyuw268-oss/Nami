// 1-3 界面那一半（立项文档阶段 1 第 3 条；12 第 4.5 节；11 第 7.2 节；D 在公告栏 22:20 给的搭法）：模型连接中途断掉，
// 界面上那个 Agent 显示出错（“模型连接中断”），之后不再显示在工作。测试进程里起 D 的按脚本回话的假模型 HTTP 服务（脚本 1-notes），
// 前面接故障代理：第一次连接照常转发，第二次连上就吞掉不回；经本机接口把它配成服务商（secret.set → provider.save → models.setDefault，
// 都在页面里用页面自己的会话凭据发），再在“交代新任务”里发任务。判定：第二次连接被吞起 35 秒内，显示状态导出里那个 Agent 的活动变成 error；
// 之后 10 秒内没有一帧回到在工作。记录那一半的判定在 tools/accept/judge/network-cut.ts（C）。显示状态导出用的是 B4 的 deriveDisplay。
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

/** 在页面里一帧一帧等，直到有 Agent 的活动是 error，返回那一帧。 */
async function firstError(arg: { readonly timeoutMs: number }): Promise<ProbeFrameView> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出（地址片段没带 probe=1？）');
  let frame = probe.current() ?? await probe.next(0, arg.timeoutMs);
  while (!frame.agents.some((agent) => agent.activity === 'error')) frame = await probe.next(frame.frameId, arg.timeoutMs);
  return frame;
}

/** 从 afterFrameId 起 quietMs 内画出的帧里，出过错的 Agent 有没有回到在工作；返回回到在工作的那一帧的活动，没有就是 null。 */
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
      // 预期失败：到点还没有新的一帧，说明画面一直没变。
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
    // providerId 在路径里，请求体里再带同名字段网关回 422（类型化客户端发之前会拿掉，这里是原样发的）。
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
