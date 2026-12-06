import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRoot, effectiveRoot, pendingQuestions, rootTasks, selectChat } from '../src/store/select/chat.js';
import { approval, assignment, ids, instruction, question, task, toolCall, userMessage, world } from './support/chatFixtures.js';

// Section 5.2: The entries for the dialogue view are launched from the world state and are numbered; approval is embedded below the tools to which they belong; questions are divided by status.

const A1 = ids.asg(1);

function sample() {
  return world({
    tasks: { [ids.root]: task(ids.root, 1), [ids.otherRoot]: task(ids.otherRoot, 50, { status: { value: 'completed', since: 1, basis: [50] } }) },
    assignments: { [A1]: assignment(1, 2, 'running'), [ids.asg(2)]: assignment(2, 51, 'completed', ids.otherRoot) },
    toolCalls: {
      [ids.call(1)]: toolCall(1, 4, 'awaiting_approval', A1, ids.apr(1)),
      [ids.call(2)]: toolCall(2, 3, 'finished', A1),
      [ids.call(3)]: toolCall(3, 52, 'finished', ids.asg(2)),
    },
    approvals: { [ids.apr(1)]: approval(1, 5), [ids.apr(2)]: approval(2, 9) },
    messages: { [ids.msg(1)]: question(1, 6, 'pending', A1), [ids.msg(2)]: userMessage(2, 8, ids.msg(1)) },
  });
}

test('[E-01] 一个根任务的条目按序号排：你的话、委派、工具调用、提问、你的回话', () => {
  const entries = selectChat(sample(), ids.root);
  assert.deepEqual(entries.map((e) => [e.seq, e.kind]), [[1, 'user_request'], [2, 'assignment'], [3, 'tool_call'], [4, 'tool_call'], [6, 'question'], [8, 'user_message'], [9, 'approval']]);
});

test('[E-01] 审批挂在所属工具调用下面，不另列；没有工具调用的审批单独一条', () => {
  const entries = selectChat(sample(), ids.root);
  const call = entries.find((e) => e.kind === 'tool_call' && e.call.toolCallId === ids.call(1));
  assert.equal(call?.kind === 'tool_call' ? call.approval?.approvalId : undefined, ids.apr(1));
  assert.deepEqual(entries.filter((e) => e.kind === 'approval').map((e) => (e.kind === 'approval' ? e.approval.approvalId : '')), [ids.apr(2)]);
});

test('[E-01] 别的根任务的条目不进来', () => {
  const other = selectChat(sample(), ids.otherRoot);
  assert.deepEqual(other.map((e) => e.kind), ['user_request', 'assignment', 'tool_call']);
  assert.deepEqual(selectChat(sample(), ids.child), []);
});

test('[E-01] 提问带它被问的那次委派，用来写“已作废”的原因', () => {
  const entries = selectChat(world({
    tasks: { [ids.root]: task(ids.root, 1) }, assignments: { [A1]: assignment(1, 9, 'interrupted') },
    messages: { [ids.msg(1)]: question(1, 6, 'voided', A1) },
  }), ids.root);
  const q = entries.find((e) => e.kind === 'question');
  assert.equal(q?.kind === 'question' ? q.assignment?.status.value : undefined, 'interrupted');
});

test('[E-01] “等你处理”的提问：只有还在等回答的（已回答、已作废的不在）', () => {
  const w = world({ messages: {
    [ids.msg(1)]: question(1, 6, 'pending', A1), [ids.msg(2)]: question(2, 7, 'answered', A1), [ids.msg(3)]: question(3, 8, 'voided', A1), [ids.msg(4)]: question(4, 5, 'pending', A1),
  } });
  assert.deepEqual(pendingQuestions(w).map((m) => m.seq), [5, 6]);
});

test('[E-01] 当前根任务：指定的在就用指定的；没指定取最近一个没结束的，没有就取最近一个', () => {
  const w = sample();
  assert.deepEqual(rootTasks(w).map((t) => t.taskId), [ids.root, ids.otherRoot]);
  assert.equal(defaultRoot(w), ids.root);
  assert.equal(effectiveRoot(w, ids.otherRoot), ids.otherRoot);
  assert.equal(effectiveRoot(w, ids.child), ids.root, '指定的已不在世界里，回到默认');
  const done = world({ tasks: { [ids.otherRoot]: task(ids.otherRoot, 50, { status: { value: 'completed', since: 1, basis: [50] } }) } });
  assert.equal(defaultRoot(done), ids.otherRoot);
  assert.equal(defaultRoot(world({})), undefined);
});

test('[E-01] 排序按创建时的序号：状态后来变了，行不跳（Z-428）', () => {
  // Assign 2 first, tool call is created later, but the status of assignment changes late; the original words of the root task are serial numbers and times when the task is created.
  const late = (n: number, created: number, changed: number) => ({ ...assignment(n, created, 'completed'), status: { value: 'completed' as const, since: changed * 1000, basis: [changed] } });
  const w = world({
    tasks: { [ids.root]: task(ids.root, 1) },
    assignments: { [A1]: late(1, 2, 90) },
    toolCalls: { [ids.call(1)]: { ...toolCall(1, 3, 'finished', A1), status: { value: 'finished' as const, since: 80_000, basis: [80] } } },
  });
  const entries = selectChat(w, ids.root);
  assert.deepEqual(entries.map((e) => [e.seq, e.kind]), [[1, 'user_request'], [2, 'assignment'], [3, 'tool_call']]);
  assert.deepEqual(entries.map((e) => e.ts), [1000, 2000, 3000], '时间也是创建时的，不是最近一次变化的');
});

test('[E-01] 你的补充指示进工作日志，按它的序号排，并带“Agent 看到了没有”', () => {
  const w = world({
    tasks: { [ids.root]: task(ids.root, 1) },
    assignments: { [A1]: assignment(1, 2, 'running') },
    toolCalls: { [ids.call(1)]: toolCall(1, 6, 'finished', A1) },
    instructions: {
      4: instruction(4, '只看 docs 目录', { includedIn: { callId: 'mcl_1' as never, seq: 5 } }),
      7: instruction(7, '别动 README'),
      9: instruction(9, '别的任务的话', { taskId: ids.otherRoot, rootTaskId: ids.otherRoot }),
    },
  });
  const entries = selectChat(w, ids.root);
  assert.deepEqual(entries.map((e) => [e.seq, e.kind]), [[1, 'user_request'], [2, 'assignment'], [4, 'instruction'], [6, 'tool_call'], [7, 'instruction']]);
  const seen = entries.flatMap((e) => (e.kind === 'instruction' ? [e.seen] : []));
  assert.deepEqual(seen, [true, false]);
});
