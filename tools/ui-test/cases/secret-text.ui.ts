// ST-1.5 Half of the interface.SR-55; Section 1.1 step 8; 07 Section 3.3, 5.4; 12 Section 4.5: one false key () is stored first testkit It's...fakeSecret).
// "New mission" posted: orders denied (422)secret_in_text The form says "You have saved key in the text..." and the mission was not created.
// Answer Box (Face)message.send The same reminder was not sent, the question was still waiting, and there was no answer in the record.
// Save key in page with page own session to document (commandInPage) The test only takes back the state code without a page. The false key is only used to get the fakeSecret Generate, unread user key files.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeSecret, processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { chatEntriesInPage, commandInPage, eventsInPage, hasTestId, openLoggedIn, testId, waitInPage } from '../page.js';
import { startUiService } from '../service.js';

const SLOT = 'provider:deepseek';
const SECRET_IN_TEXT = '你写的文字里有已保存的密钥，没有发出；请删掉后再发';
/** Scripts 1-ask The first round of the user's statement was that greeting.txt. */
const ASK_REQUEST = '在工作文件夹里新建 greeting.txt，写一句英文问候';

test('[ST-1.5] 把已保存的密钥贴进“交代新任务”：命令被拒，表单上说明“有已保存的密钥，没有发出”，没建出任务', async () => {
  const secret = fakeSecret('ui');
  const service = await startUiService('secret-text');
  const browser = await launchHeadless('secret-text');
  try {
    const page = await openLoggedIn(browser, service);
    const saved = await commandInPage(page, { method: 'PUT', path: `/secrets/${SLOT}`, body: { value: secret }, key: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV' });
    assert.equal(saved, 200, '先把假密钥存进密钥库');
    await waitInPage(page, '空数据目录直接显示“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(`用这个登录：${secret}`);
    await page.locator(testId('newtask.submit')).click();
    await waitInPage(page, '表单上的拒收说明', hasTestId, { selector: testId('newtask.error'), text: SECRET_IN_TEXT });
    assert.deepEqual(await eventsInPage(page, { types: ['task.created'] }), [], '任务没建出来：记录里没有 task.created');
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});

test('[ST-1.5] 回答框里写了已保存的密钥：界面提示没有发出，提问仍在等，记录里没有这次回答', async () => {
  const secret = fakeSecret('answer');
  const service = await startUiService('secret-answer', { script: '1-ask' });
  const browser = await launchHeadless('secret-answer');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    const saved = await commandInPage(page, { method: 'PUT', path: `/secrets/${SLOT}`, body: { value: secret }, key: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FB0' });
    assert.equal(saved, 200, '先把假密钥存进密钥库');
    await waitInPage(page, '空数据目录直接显示“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(ASK_REQUEST);
    await page.locator(testId('newtask.submit')).click();
    await waitInPage(page, '提问下面的回答框', hasTestId, { selector: testId('chat.answer') }, 120_000);
    const before = (await eventsInPage(page, { types: ['message.sent'] })).map((event) => event.seq);
    const box = page.locator(testId('chat.answer'));
    await box.locator('textarea').fill(`用这个登录：${secret}`);
    await box.locator('button').click();
    const error = `${testId('chat.answer')} ${testId('textbox.error')}`;
    await waitInPage(page, '回答框上的拒收说明', hasTestId, { selector: error, text: SECRET_IN_TEXT });
    assert.equal((await page.locator(error).innerText()).trim(), SECRET_IN_TEXT, '提示是系统写的那句，不含密钥原值');
    assert.ok((await box.locator('textarea').inputValue()).length > 0, '没有发出，草稿还在回答框里');
    const entries = await chatEntriesInPage(page);
    const question = entries.find((entry) => entry.kind === 'question');
    assert.equal(question?.status, 'pending', '提问仍在等回答');
    assert.equal(entries.some((entry) => entry.kind === 'user_message'), false, '对话里没有这次回答');
    assert.deepEqual((await eventsInPage(page, { types: ['message.sent'] })).map((event) => event.seq), before, '记录里没有这次回答');
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
