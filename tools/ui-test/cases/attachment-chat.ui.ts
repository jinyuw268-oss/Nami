// 2-21, ST-2.9, ST-2.10 The interface is half (07 Section 5.6): the attachment name is visible in the dialogue, the graphic thumbnails are marked with the key next to the name.
import { test } from 'node:test';
import type { SecretStore } from '@product/contracts';
import { fakeSecret, processRegistry, SeededIds } from '@product/testkit';
import { repoRoot } from '../../check/lib/files.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';
import { launchHeadless } from '../browser.js';
import { openLoggedIn } from '../page.js';
import { startUiService, type UiService } from '../service.js';
import { dismissIntro } from '../task-flow.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const IMAGE_NAME = 'shot.png';
const SECRET_NAME = 'secret.txt';

test('[2-21] 对话里看得到附件名、缩略图，含密钥的标在名字旁', async () => {
  const s = await Scenario.open({ root: repoRoot, script: '2-image-plain' });
  let service: UiService | undefined;
  const browser = await launchHeadless('attachment-chat');
  try {
    const secrets = s.service.kernel.slot('secrets') as SecretStore | undefined;
    if (secrets === undefined) throw new Error('secrets 位置没有实现');
    const secret = fakeSecret('chat-file');
    await secrets.set('provider:scripted', secret, USER);
    await s.useScriptedModel('see');
    const image = await s.journal().blobs.put(new Uint8Array(PNG), 'image/png', { name: IMAGE_NAME });
    const text = await s.journal().blobs.put(new TextEncoder().encode(`keep ${secret} end\n`), 'text/plain; charset=utf-8', { copy: true, name: SECRET_NAME });
    if (text.containsSecret !== true) throw new Error('含密钥的附件没有 containsSecret');
    const agentId = (await s.events()).find((e) => isEvent(e, 'agent.created') && e.data.origin === 'default');
    if (agentId === undefined || !isEvent(agentId, 'agent.created')) throw new Error('没有默认 Agent');
    const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
    await s.orchestrator().createRootTask({
      taskId, request: '看看时间线上的附件', workspace: s.dirs.workspace,
      mode: { kind: 'solo', agentId: agentId.data.agentId },
      userAttachments: [{ blob: image, name: IMAGE_NAME }, { blob: text, name: SECRET_NAME }],
    }, USER);
    await s.until((all) => all.some((e) => isEvent(e, 'task.created') && e.data.taskId === taskId));
    await s.stop();
    service = await startUiService('attachment-chat', { dir: s.dirs.base, script: '2-image-plain' });
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    await page.getByText(IMAGE_NAME).waitFor({ timeout: 30_000 });
    await page.getByText(SECRET_NAME).waitFor();
    await page.getByText('含密钥').waitFor();
    await page.locator('[data-test="chat.attachment.thumb"]').waitFor();
  } finally {
    await browser.close();
    if (service !== undefined) await service.stop();
    await s.close();
  }
  processRegistry.assertAllExited();
});
