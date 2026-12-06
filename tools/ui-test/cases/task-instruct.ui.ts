// 2-13 Half of the interface (12 § 5.5; 04b Section 10.1: scene 2 -instruct The blogger says that the police are not responsible for the crime.
// The next model is called for, and the dialogue view will see that.
import { test } from 'node:test';
import { FakeToolProvider, Gates, processRegistry } from '@product/testkit';
import { repoRoot } from '../../check/lib/files.js';
import { INSTRUCT_GATE, INSTRUCT_SCRIPT, INSTRUCT_TEXT, instructChild, reachGatedChild } from '../../scenarios/2-instruct.js';
import { isEvent, Scenario } from '../../scenarios/harness.js';
import { launchHeadless } from '../browser.js';
import { openLoggedIn } from '../page.js';
import { startUiService, type UiService } from '../service.js';
import { dismissIntro } from '../task-flow.js';

test('[2-13] 对话视图看得到给子任务的补充指示', async () => {
  const gates = new Gates();
  const s = await Scenario.open({ root: repoRoot, script: INSTRUCT_SCRIPT, providers: [new FakeToolProvider({ gates })] });
  let service: UiService | undefined;
  const browser = await launchHeadless('instruct');
  try {
    const { agentId, assignmentId } = await reachGatedChild(s);
    const seq = await instructChild(s, agentId, assignmentId);
    gates.release(INSTRUCT_GATE);
    await s.until((all) => all.some((event) => (
      isEvent(event, 'model.call_started') && event.seq > seq && event.scope.assignmentId === assignmentId
      && event.data.input.includes.instructions.includes(seq)
    )));
    await s.stop();
    service = await startUiService('instruct', { dir: s.dirs.base, script: INSTRUCT_SCRIPT });
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    await page.getByText(INSTRUCT_TEXT).waitFor({ timeout: 30_000 });
    await page.getByText('补充指示').first().waitFor();
  } finally {
    await browser.close();
    if (service !== undefined) await service.stop();
    await s.close();
  }
  processRegistry.assertAllExited();
});
