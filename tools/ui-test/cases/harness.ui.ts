// Run the shelf self-check: no window Chrome Both the service and the service operated separately were available and login; the process numbers were missing after closing and the temporary catalogue was deleted;
// There's no login on the page, no address.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { openLoggedIn } from '../page.js';
import { describeStop, startUiService } from '../service.js';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // Expected failure: the process is gone.
    return false;
  }
}

test('[P1-26] 架子：起服务、起无窗口浏览器、登录看到主页面；收尾后两个进程都退出、临时目录都删掉、页面里没有登录码', async () => {
  const service = await startUiService('harness');
  const browser = await launchHeadless('harness');
  const pids = [service.pid, browser.pid];
  try {
    const page = await openLoggedIn(browser, service);
    const html = await page.content();
    assert.doesNotMatch(html, /lgc_[A-Za-z0-9_-]{20,}/, '页面里不该有登录码');
    assert.doesNotMatch(page.url(), /login=/);
  } finally {
    await browser.close();
    const stopped = await service.stop();
    assert.deepEqual(stopped, { code: 0, forced: false }, `SIGTERM 后要按时退出、退出码 0：${describeStop(stopped)}`);
  }
  assert.deepEqual(pids.filter(alive), [], '记下的进程号都该退出了');
  assert.equal(fs.existsSync(path.dirname(service.dataDir)), false, '数据目录该删掉了');
  processRegistry.assertAllExited();
});
