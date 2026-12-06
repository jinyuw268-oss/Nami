import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeSameTask, type TaskView } from '../../accept/judge/same-task.js';

const NOTES = '1. 回复邮件\n2. 整理发票\n3. 写周报\n';
const TYPES = ['service.started', 'task.created', 'model.call_started', 'tool.call_finished', 'task.completed'];

function side(patch: Partial<TaskView> = {}): TaskView {
  return { mode: 'standalone', types: TYPES, fileText: NOTES, exitCode: 0, ...patch };
}

test('[1-11] 两边都做完、文件一致、事件类型顺序一致、模式分别是 standalone 和 desktop，就通过', () => {
  const decided = judgeSameTask(side(), side({ mode: 'desktop' }));
  assert.equal(decided.status, 'pass');
  assert.match(decided.notes.join(''), /文件一致/);
});

test('[1-11] 任务没做完、任务失败、停服务没有退出码，都记没运行，不记通过', () => {
  const open = judgeSameTask(side({ types: ['service.started'] }), side({ mode: 'desktop' }));
  assert.equal(open.status, 'not_run');
  assert.match(open.notes.join(''), /没运行完/);
  const failed = judgeSameTask(side({ types: [...TYPES, 'task.failed'] }), side({ mode: 'desktop' }));
  assert.equal(failed.status, 'not_run');
  assert.match(failed.notes.join(''), /失败/);
  const killed = judgeSameTask(side({ exitCode: null }), side({ mode: 'desktop' }));
  assert.equal(killed.status, 'not_run');
  assert.match(killed.notes.join(''), /没有退出码/);
});

test('[1-11] 文件不一致、事件顺序不一致、模式不对、退出码不是 0，都记不通过', () => {
  assert.equal(judgeSameTask(side({ fileText: '别的\n' }), side({ mode: 'desktop' })).status, 'fail');
  assert.equal(judgeSameTask(side({ fileText: undefined }), side({ mode: 'desktop' })).status, 'fail');
  assert.equal(judgeSameTask(side({ types: [...TYPES, 'message.sent'] }), side({ mode: 'desktop' })).status, 'fail');
  assert.equal(judgeSameTask(side({ mode: 'desktop' }), side({ mode: 'desktop' })).status, 'fail');
  assert.equal(judgeSameTask(side({ exitCode: 1 }), side({ mode: 'desktop' })).status, 'fail');
});
