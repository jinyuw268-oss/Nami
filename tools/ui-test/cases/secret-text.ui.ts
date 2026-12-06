// ST-1.5 界面那一半（10 SR-55；08 第 1.1 节第 8 步；07 第 3.3、5.4 节；12 第 4.5 节）：先存一个假密钥（testkit 的 fakeSecret）。
// “交代新任务”贴进去：命令被拒（422 secret_in_text），表单上显示“你写的文字里有已保存的密钥……”，任务没建出来。
// 回答框（发 message.send 的输入框）写进去：同样提示没有发出，提问仍在等，记录里没有这次回答。
// 存密钥在页面里用页面自己的会话凭据发（commandInPage），凭据不出页面，测试只拿回状态码。假密钥只由 fakeSecret 生成，不读用户的密钥文件。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeSecret, processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { chatEntriesInPage, commandInPage, eventsInPage, hasTestId, openLoggedIn, testId, waitInPage } from '../page.js';
import { startUiService } from '../service.js';

const SLOT = 'provider:deepseek';
const SECRET_IN_TEXT = '你写的文字里有已保存的密钥，没有发出；请删掉后再发';
/** 脚本 1-ask 的第一轮要求用户那句话里有 greeting.txt。 */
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
