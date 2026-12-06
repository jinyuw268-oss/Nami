import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderPickCoordinator } from '../src/folder-picker.js';
import { MemoryLog } from './fakes.js';
import { FakeDialogs, FakeService, flush } from './fake-dialogs.js';

function rig() {
  const dialogs = new FakeDialogs();
  const log = new MemoryLog();
  const service = new FakeService();
  return { dialogs, log, service, picker: new FolderPickCoordinator({ dialogs, log }) };
}

test('选了一个：把路径回给服务；单选时只取第一个', async () => {
  const r = rig();
  r.picker.handle({ id: 7, purpose: 'workspace', multiple: false }, r.service);
  assert.deepEqual(r.dialogs.picks[0]?.spec, { title: '选择文件夹', multiple: false });
  r.dialogs.picks[0]?.answer(['/a', '/b']);
  await flush();
  assert.deepEqual(r.service.sent, [{ type: 'folder_picked', id: 7, paths: ['/a'] }]);
});

test('多选：全部回；取消或空选：回 null', async () => {
  const r = rig();
  r.picker.handle({ id: 1, purpose: 'x', multiple: true }, r.service);
  r.dialogs.picks[0]?.answer(['/a', '/b']);
  await flush();
  r.picker.handle({ id: 2, purpose: 'x', multiple: true }, r.service);
  r.dialogs.picks[1]?.answer(null);
  await flush();
  r.picker.handle({ id: 3, purpose: 'x', multiple: true }, r.service);
  r.dialogs.picks[2]?.answer([]);
  await flush();
  assert.deepEqual(r.service.sent, [
    { type: 'folder_picked', id: 1, paths: ['/a', '/b'] },
    { type: 'folder_picked', id: 2, paths: null },
    { type: 'folder_picked', id: 3, paths: null },
  ]);
});

test('已经有一个在等：新的立刻回 null，不开第二个选择框', async () => {
  const r = rig();
  r.picker.handle({ id: 1, purpose: 'x', multiple: false }, r.service);
  r.picker.handle({ id: 2, purpose: 'x', multiple: false }, r.service);
  assert.equal(r.dialogs.picks.length, 1);
  assert.deepEqual(r.service.sent, [{ type: 'folder_picked', id: 2, paths: null }]);
  r.dialogs.picks[0]?.answer(['/a']);
  await flush();
  assert.deepEqual(r.service.sent[1], { type: 'folder_picked', id: 1, paths: ['/a'] });
});

test('选择框出错：回 null；本机服务没了：关掉选择框，不回复', async () => {
  const r = rig();
  r.picker.handle({ id: 1, purpose: 'x', multiple: false }, r.service);
  r.dialogs.picks[0]?.fail();
  await flush();
  assert.deepEqual(r.service.sent, [{ type: 'folder_picked', id: 1, paths: null }]);
  r.picker.handle({ id: 2, purpose: 'x', multiple: false }, r.service);
  r.picker.abortAll();
  await flush();
  assert.equal(r.dialogs.picks[1]?.signal.aborted, true);
  assert.equal(r.service.sent.length, 1);
});

test('日志不记 purpose 和路径', async () => {
  const r = rig();
  r.picker.handle({ id: 1, purpose: '内部用途QRS', multiple: false }, r.service);
  r.dialogs.picks[0]?.answer(['/secret-name/proj']);
  await flush();
  assert.doesNotMatch(r.log.text, /QRS|secret-name/);
});
