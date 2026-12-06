import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelButtonOf, judgeNativeDownload, judgeNativeExternalLink, judgeNativePickFolder, judgeNativeWriteFailure } from '../../shell-check/native-judge.js';
import { exitCodeOf, HALT_EXIT, outcomeOf } from '../../shell-check/outcome.js';

test('[Z-473] 外部链接真点的判定：按钮、地址、取消后不交给系统、打开后只交一个地址，缺一不可', () => {
  const box = { buttons: ['打开', '取消'], texts: ['要用系统浏览器打开下面的地址吗？', 'native-link-test.invalid/path'] };
  const good = { firstDialog: box, goneAfterCancel: true, openedAfterCancel: [], secondDialog: box, goneAfterOpen: true, openedAfterOpen: ['openExternal:https://x.invalid/p'], url: 'https://x.invalid/p', host: 'native-link-test.invalid' };
  assert.deepEqual(judgeNativeExternalLink({ ...good, firstDialog: box }).filter((entry) => !entry.includes('地址')), []);
  assert.ok(judgeNativeExternalLink({ ...good, firstDialog: undefined })[0]?.includes('没有出现'));
  assert.ok(judgeNativeExternalLink({ ...good, openedAfterCancel: ['openExternal:https://x.invalid/p'] }).some((entry) => entry.includes('点“取消”之后还是交给系统')));
  assert.ok(judgeNativeExternalLink({ ...good, openedAfterOpen: [] }).some((entry) => entry.includes('恰有')));
  assert.ok(judgeNativeExternalLink({ ...good, firstDialog: { ...box, buttons: ['好'] } }).some((entry) => entry.includes('按钮')));
  assert.ok(judgeNativeExternalLink({ ...good, goneAfterCancel: false }).some((entry) => entry.includes('还在')));
  assert.ok(judgeNativeExternalLink({ ...good, secondDialog: undefined }).some((entry) => entry.includes('再次')));
});

test('[Z-473] 下载保存框真点的判定：没经保存框、没点到取消、结果不是 cancelled、外壳自己打开了东西，都是问题', () => {
  const good = { dialog: { buttons: ['取消', '存储'] }, cancelPressed: true, state: 'cancelled', opened: [], savePathAtStart: '' };
  assert.deepEqual(judgeNativeDownload(good), []);
  assert.deepEqual(judgeNativeDownload({ ...good, dialog: { buttons: ['Cancel', 'Save'] } }), []);
  assert.ok(judgeNativeDownload({ ...good, savePathAtStart: undefined })[0]?.includes('没有到达'));
  assert.ok(judgeNativeDownload({ ...good, savePathAtStart: '某路径' })[0]?.includes('没经保存框'));
  assert.ok(judgeNativeDownload({ ...good, dialog: undefined }).some((entry) => entry.includes('没有出现保存框')));
  assert.ok(judgeNativeDownload({ ...good, cancelPressed: false }).some((entry) => entry.includes('没能点到')));
  assert.ok(judgeNativeDownload({ ...good, state: 'completed' }).some((entry) => entry.includes('cancelled')));
  assert.ok(judgeNativeDownload({ ...good, opened: ['openPath:x'] }).some((entry) => entry.includes('自己打开')));
  assert.equal(cancelButtonOf(['存储']), undefined);
});

test('[Z-473] 写入失败真点的判定：重新启动要恢复并停在新服务上，退出要真退出且不再重启', () => {
  const box = { buttons: ['重新启动', '退出'], texts: ['本机服务写不进数据目录（磁盘满了）'] };
  const good = { firstDialog: box, readyCountAfterRestart: 2, windowUrlAfterRestart: 'http://127.0.0.1:5002/#x', latestPort: 5002, secondDialog: box, shellExitedAfterQuit: true, restartedAfterQuit: false };
  assert.deepEqual(judgeNativeWriteFailure(good), []);
  assert.equal(judgeNativeWriteFailure({ ...good, firstDialog: undefined }).length, 1);
  assert.ok(judgeNativeWriteFailure({ ...good, readyCountAfterRestart: 1 }).some((entry) => entry.includes('第二次')));
  assert.ok(judgeNativeWriteFailure({ ...good, windowUrlAfterRestart: 'http://127.0.0.1:5001/' }).some((entry) => entry.includes('新的本机服务')));
  assert.ok(judgeNativeWriteFailure({ ...good, secondDialog: undefined }).some((entry) => entry.includes('再次写满')));
  assert.ok(judgeNativeWriteFailure({ ...good, shellExitedAfterQuit: false }).some((entry) => entry.includes('没有退出')));
  assert.ok(judgeNativeWriteFailure({ ...good, restartedAfterQuit: true }).some((entry) => entry.includes('自动重启')));
});

test('[Z-473] 汇总：有 halt 的结果退出码 5，比 fail 优先', () => {
  const halted = { ...outcomeOf('native-download', [], ['出现不是本产品引出的系统提示']), halt: '出现不是本产品引出的系统提示' };
  assert.equal(exitCodeOf([outcomeOf('a', ['坏了']), halted]), HALT_EXIT);
  assert.equal(HALT_EXIT, 5);
});

test('[Z-502] 选文件夹框真点“取消”的判定：框出现、点到取消、框没了、外壳日志一出一取消、工作文件夹一栏不变，缺一不可', () => {
  const good = { dialog: { buttons: ['新建文件夹', '取消', '打开'] }, cancelPressed: true, gone: true, before: '', after: '', folder: ['shown', 'cancelled'] as const };
  assert.deepEqual(judgeNativePickFolder(good), []);
  assert.match(judgeNativePickFolder({ ...good, dialog: undefined, folder: [] }).join(), /没有出现选文件夹框.*没有选文件夹的记录/);
  assert.match(judgeNativePickFolder({ ...good, dialog: { buttons: ['打开'] } }).join(), /没有“取消”/);
  assert.match(judgeNativePickFolder({ ...good, cancelPressed: false }).join(), /没能点到/);
  assert.match(judgeNativePickFolder({ ...good, gone: false }).join(), /还在/);
  assert.match(judgeNativePickFolder({ ...good, folder: ['shown', 'picked'] }).join(), /弹出选择框、选了/);
  assert.match(judgeNativePickFolder({ ...good, after: '取消却带回来的路径' }).join(), /一栏变了/);
  assert.match(judgeNativePickFolder({ ...good, after: undefined }).join(), /读不到/);
});
