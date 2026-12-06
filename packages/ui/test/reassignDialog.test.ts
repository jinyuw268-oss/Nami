import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentId, FileEffect, TaskId } from '@product/protocol';
import { ReassignForm } from '../src/app/TaskActions.js';
import { mergeChangedFiles } from '../src/store/select/reassignFiles.js';
import { flush, started } from './support/storeHarness.js';

// 04b Section 10.2, 07 Section 6.4: reassignment to list documents that were re-assigned in the previous post, which can be created in the box Agent...the ceiling is calculated by the service end.

const FROM = 'agt_0123456789ABCDEFGHJKMNPQRS' as AgentId;
const OTHER = 'agt_22222222222222222222222222' as AgentId;
const TASK = 'tsk_0123456789ABCDEFGHJKMNPQRS' as TaskId;

test('[P2-13] 同一路径后来的改动盖过前面的；移动记成删旧的、建新的', () => {
  const files = mergeChangedFiles([
    [{ op: 'create', path: 'a.txt' }, { op: 'create', path: 'b.txt' }],
    [{ op: 'modify', path: 'a.txt' }, { op: 'delete', path: 'b.txt' }, { op: 'move', path: 'c.txt', to: 'd.txt' }],
  ]);
  assert.deepEqual(files, [
    { path: 'a.txt', op: 'modify' },
    { path: 'b.txt', op: 'delete' },
    { path: 'c.txt', op: 'delete' },
    { path: 'd.txt', op: 'create' },
  ]);
});

test('[P2-13] 改派对话框列出文件，并能填新 Agent 的名字、岗位和模型', () => {
  const html = renderToStaticMarkup(createElement(ReassignForm, {
    taskId: TASK, agents: [{ id: OTHER, name: '接手' }],
    files: [{ path: 'a.txt', op: 'modify' }],
    models: [{ ref: { providerId: 'deepseek', modelId: 'v4' }, displayName: 'DeepSeek V4' }],
    onSubmit: () => undefined, onClose: () => undefined,
  }));
  assert.match(html, /这些文件留在工作文件夹里，不会回滚/);
  assert.match(html, /data-test="task\.reassign\.file"[^>]*data-path="a\.txt"[^>]*data-op="modify"/);
  assert.match(html, /修改 a\.txt/);
  assert.match(html, /data-test="task\.reassign\.new"/);
  assert.match(html, /data-test="task\.reassign\.name"/);
  assert.match(html, /data-test="task\.reassign\.role"/);
  assert.match(html, /data-test="task\.reassign\.model"/);
  assert.match(html, /DeepSeek V4/);
});

test('[P2-13] 打开改派时按这个任务取 tool.call_finished 的文件改动', async () => {
  const h = await started();
  const effects: FileEffect[] = [{ op: 'create', path: 'note.txt' }];
  h.client.answer = (name, params) => {
    if (name === 'models.list') return [];
    if (name !== 'events.list') throw new Error(`不该查询 ${name}`);
    const query = params as { agentId?: string; types?: string[] };
    assert.equal(query.agentId, FROM);
    assert.deepEqual(query.types, ['tool.call_finished']);
    return {
      events: [{
        type: 'tool.call_finished', scope: { taskId: TASK, agentId: FROM },
        data: { effects },
      }, {
        type: 'tool.call_finished', scope: { taskId: 'tsk_99999999999999999999999999', agentId: FROM },
        data: { effects: [{ op: 'delete', path: 'other.txt' }] },
      }],
      headSeq: 3,
    };
  };
  const files = await h.store.taskFiles(FROM, TASK);
  await flush();
  assert.deepEqual(files, [{ path: 'note.txt', op: 'create' }]);
  h.store.stop();
  h.clock.dispose();
});
