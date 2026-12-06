import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import type { CommandResult } from '@product/protocol';
import { pickFolder } from '../src/store/pickFolder.js';
import { createFakeClient } from './support/fakeClient.js';
import { cmdId, flush } from './support/storeHarness.js';

// 07 Section 5.4: "Select..." hair in desktop windows dialog.pickFolder, paths Yes null You canceled; back on your own 409 dialog_unavailable I can only fill the path with my hands.

const applied = (data: unknown): CommandResult => ({ commandId: cmdId(1), status: 'applied', data });

test('[E-01] 选了文件夹：交出路径，命令带上用途', async () => {
  const client = createFakeClient();
  const outcome = pickFolder(client, 'work_folder');
  assert.deepEqual(client.sent.map((s) => [s.name, s.params]), [['dialog.pickFolder', { purpose: 'work_folder' }]]);
  client.sent[0]?.resolve(applied({ paths: ['out/tmp/demo/work'] }));
  assert.deepEqual(await outcome, { kind: 'picked', paths: ['out/tmp/demo/work'] });
});

test('[E-01] 要多选：把 multiple 带上', async () => {
  const client = createFakeClient();
  void pickFolder(client, 'work_folder', true); // Only see the parameters sent; hung-up request test is complete and dropped
  await flush();
  assert.deepEqual(client.sent[0]?.params, { purpose: 'work_folder', multiple: true });
});

test('[E-01] 你取消了（paths 为 null）：不是错误', async () => {
  const client = createFakeClient();
  const outcome = pickFolder(client, 'work_folder');
  client.sent[0]?.resolve(applied({ paths: null }));
  assert.deepEqual(await outcome, { kind: 'cancelled' });
});

test('[E-01] 409 dialog_unavailable：说明没有选择框，要求手填路径', async () => {
  const client = createFakeClient();
  const outcome = pickFolder(client, 'work_folder');
  client.sent[0]?.reject(new ApiError({ code: 'dialog_unavailable', status: 409, message: 'no shell', retryable: false }));
  assert.deepEqual(await outcome, { kind: 'failed', text: '单独运行时没有系统的文件夹选择框，请直接填写路径', manual: true });
});

test('[E-01] 别的接口错误：翻成文字，仍可手填；网络断了也是', async () => {
  const client = createFakeClient();
  const outcome = pickFolder(client, 'work_folder');
  client.sent[0]?.reject(new ApiError({ code: 'network_error', status: 0, message: 'x', retryable: true }));
  assert.deepEqual(await outcome, { kind: 'failed', text: '连不上本机服务', manual: true });
});

test('[E-01] 回应里没有 paths：按“回应不是约定的格式”处理，不当成取消', async () => {
  const client = createFakeClient();
  const outcome = pickFolder(client, 'work_folder');
  client.sent[0]?.resolve(applied(undefined));
  assert.deepEqual(await outcome, { kind: 'failed', text: '本机服务的回应不是约定的格式', manual: true });
});

test('[E-01] 不是接口错误的异常是缺陷：原样抛出，不吞', async () => {
  const client = createFakeClient();
  const outcome = pickFolder(client, 'work_folder');
  client.sent[0]?.reject(new TypeError('坏了'));
  await assert.rejects(outcome, /坏了/);
});
