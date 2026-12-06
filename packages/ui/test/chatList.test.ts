import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatList, type ChatListProps } from '../src/app/ChatList.js';
import { TextBox } from '../src/app/AnswerBox.js';
import { sendAnswer, sendInstruction } from '../src/app/ChatView.js';
import { withDraft } from '../src/store/local.js';
import { selectChat } from '../src/store/select/chat.js';
import { started } from './support/storeHarness.js';
import { approval, assignment, ids, instruction, question, task, toolCall, userMessage, world } from './support/chatFixtures.js';

// 07 Section 5.2 (tentative text): display of three states of question; approval card embedded under tool call lines; answer sent message.send.

const A1 = ids.asg(1);

function render(w: ReturnType<typeof world>, extra: Partial<ChatListProps> = {}): string {
  const props: ChatListProps = {
    entries: selectChat(w, ids.root), nameOf: () => '检索员', taskTitle: () => '整理样例资料', formatTime: (at) => `T${at}`, now: 600_000,
    renderApproval: (state): ReactNode => createElement('i', { 'data-slot': 'approval', 'data-id': state.approvalId }),
    renderAnswer: (message): ReactNode => createElement('i', { 'data-slot': 'answer', 'data-id': message.messageId }),
    onBasis: () => undefined, ...extra,
  };
  return renderToStaticMarkup(createElement(ChatList, props));
}

const base = { tasks: { [ids.root]: task(ids.root, 1) } };

test('[E-01] 等回答的提问：写“等你回答”，带回答框', () => {
  const html = render(world({ ...base, assignments: { [A1]: assignment(1, 2, 'waiting') }, messages: { [ids.msg(1)]: question(1, 6, 'pending', A1) } }));
  assert.match(html, /等你回答/);
  assert.match(html, /data-slot="answer"/);
  assert.match(html, /样例提问 1/);
  assert.doesNotMatch(html, /已作废|已回答/);
});

test('[E-01] 已回答的提问：写“已回答”，不再有回答框', () => {
  const html = render(world({ ...base, assignments: { [A1]: assignment(1, 2, 'running') }, messages: { [ids.msg(1)]: question(1, 6, 'answered', A1) } }));
  assert.match(html, /已回答/);
  assert.doesNotMatch(html, /data-slot="answer"|等你回答/);
});

test('[E-01] 已作废的提问：写“已作废：这次分派…”，原因随那次委派的结局；回答框换成说明', () => {
  const cases: ReadonlyArray<[Parameters<typeof assignment>[2], string]> = [['completed', '已完成'], ['interrupted', '已中断'], ['failed', '已失败'], ['cancelled', '已取消']];
  for (const [status, text] of cases) {
    const html = render(world({ ...base, assignments: { [A1]: assignment(1, 9, status) }, messages: { [ids.msg(1)]: question(1, 6, 'voided', A1) } }));
    assert.match(html, new RegExp(`已作废：这次分派${text}`), status);
    assert.match(html, /这个提问不用回答了；要补充说明，可以直接给它发指令/);
    assert.doesNotMatch(html, /data-slot="answer"|等你回答/);
  }
});

test('[E-01] 审批卡片嵌在所属工具调用行下面（同一个条目里）', () => {
  const html = render(world({ ...base, assignments: { [A1]: assignment(1, 2, 'running') }, toolCalls: { [ids.call(1)]: toolCall(1, 4, 'awaiting_approval', A1, ids.apr(1)) }, approvals: { [ids.apr(1)]: approval(1, 5) } }));
  assert.match(html, /读取样例文件 1/);
  assert.match(html, /等你批准/);
  assert.match(html, /已等 /);
  const row = /<li[^>]*data-kind="tool_call"[\s\S]*?<\/li>/.exec(html)?.[0] ?? '';
  assert.match(row, /data-slot="approval" data-id="apr_0+1"/);
  assert.equal((html.match(/data-slot="approval"/g) ?? []).length, 1, '不重复列一条独立的审批');
});

test('[E-01] 你的话：根任务原话带“你 →”，回答带“回答”标记；每行有时间和序号标签', () => {
  const html = render(world({
    ...base, assignments: { [A1]: assignment(1, 2, 'running') },
    messages: { [ids.msg(1)]: question(1, 6, 'answered', A1), [ids.msg(2)]: userMessage(2, 8, ids.msg(1)) },
  }));
  assert.match(html, /你 → 检索员/);
  assert.match(html, /把样例资料整理成一页/);
  assert.match(html, /你 → 检索员 · 回答/);
  assert.match(html, /样例回话 2/);
  assert.match(html, /<time[^>]*>T8000<\/time>/);
  assert.match(html, /<time[^>]*>T1000<\/time>/, '原话用任务创建时的时间（Z-428）');
  assert.match(html, /data-test="chat\.seq"[^>]*>#1</);
  assert.match(html, /data-test="chat\.seq"[^>]*>#8</);
});

test('[E-01] 你的话下面列出附件名，图片留缩略图位，含密钥的在名字旁标出来', () => {
  const shot = {
    ref: 'att:0123456789ab', name: 'shot.png', kind: 'image' as const,
    blob: { hash: 'a'.repeat(64), size: 8, mime: 'image/png' },
  };
  const secret = {
    ref: 'att:0123456789ac', name: 'secret.txt', kind: 'file' as const,
    blob: { hash: 'b'.repeat(64), size: 4, mime: 'text/plain', containsSecret: true as const },
  };
  const root = task(ids.root, 1, {
    root: {
      request: '把样例资料整理成一页', workspace: 'out/tmp/sample/work', team: { source: 'adhoc' }, start: 'solo', leadAgentId: ids.agent,
      maxParallel: 1, paused: { value: null, since: 1000, basis: [1] }, openedWith: [shot],
    },
  });
  const html = render(world({
    tasks: { [ids.root]: root },
    assignments: { [A1]: assignment(1, 2, 'running') },
    messages: { [ids.msg(2)]: { ...userMessage(2, 8), userAttachments: [secret] } },
  }));
  assert.match(html, /data-test="chat\.attachment"[^>]*data-kind="image"/);
  assert.match(html, /shot\.png/);
  assert.match(html, /secret\.txt/);
  assert.match(html, /data-test="chat\.attachment\.secret"[^>]*>含密钥</);
  assert.match(html, /这个文件里有你保存过的密钥；导出时默认不带它/);
});

test('[E-01] 序号标签：每行都有（点开是依据面板），原话也有任务创建时的序号（Z-428）', () => {
  const html = render(world({ ...base, assignments: { [A1]: assignment(1, 2, 'running') } }));
  assert.equal((html.match(/data-test="chat\.seq"/g) ?? []).length, 2);
  assert.match(html, /data-test="chat\.seq"[^>]*>#1</);
  assert.match(html, /data-test="chat\.seq"[^>]*>#2</);
});

test('[E-01] 模型写的提问摘要和正文一律经模型文字组件（标“模型写的”）', () => {
  const q = { ...question(1, 6, 'pending', A1), summary: { modelText: '模型写的摘要' }, body: { modelText: '模型写的正文' } };
  const html = render(world({ ...base, assignments: { [A1]: assignment(1, 2, 'running') }, messages: { [ids.msg(1)]: q } }));
  assert.match(html, /data-test="model-text\.inline"[^>]*>模型写的摘要</);
  assert.match(html, /data-test="model-text\.block"/);
});

test('[E-01] 输入框：空的不能发；发送中不能再发；错误写出来', () => {
  const box = (extra: Partial<Parameters<typeof TextBox>[0]> = {}): string => renderToStaticMarkup(createElement(TextBox, {
    value: '好', placeholder: 'p', sendLabel: '回答', busy: false, testId: 'chat.answer', onChange: () => undefined, onSend: () => undefined, ...extra,
  }));
  assert.doesNotMatch(box(), /disabled/);
  assert.match(box({ value: '  ' }), /<button[^>]*disabled=""/);
  assert.match(box({ busy: true }), /<button[^>]*disabled=""/);
  assert.match(box({ errorText: '没发出去' }), /role="alert"[^>]*>没发出去</);
  assert.match(box({ frozen: true }), /<button[^>]*disabled=""/, '断开时不能发送');
});

test('[E-01] 回答：发 message.send，带注入的消息标识和 inReplyTo；成功才丢草稿', async () => {
  const h = await started();
  const q = question(1, 6, 'pending', A1);
  h.store.local((l) => ({ ...l, drafts: { ...l.drafts, [`answer:${q.messageId}`]: '用第二个' } }));
  const outcome = sendAnswer(h.store, q, '  用第二个 ');
  const sent = h.client.sent[0];
  assert.equal(sent?.name, 'message.send');
  assert.deepEqual(sent?.params, { messageId: 'msg_00000000000000000000000801', inReplyTo: q.messageId, body: '用第二个' });
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await outcome)?.ok, true);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.drafts[`answer:${q.messageId}`], undefined);
});

test('[E-01] 空的回答不发', async () => {
  const h = await started();
  assert.equal(await sendAnswer(h.store, question(1, 6, 'pending', A1), '   '), undefined);
  assert.equal(h.client.sent.length, 0);
});

test('[E-01] 补充指示：agent.instruct 发给根任务的负责人', async () => {
  const h = await started();
  const outcome = sendInstruction(h.store, ids.root, ids.agent, ' 改用第二个目录 ');
  const sent = h.client.sent[0];
  assert.equal(sent?.name, 'agent.instruct');
  assert.deepEqual(sent?.params, { agentId: ids.agent, text: '改用第二个目录', target: { taskId: ids.root } });
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await outcome)?.ok, true);
});

test('[E-01] 选了“立即”：agent.instruct 带 urgent，成功后丢掉这个选择；空的仍不发', async () => {
  const h = await started();
  h.store.local((local) => withDraft(local, `instruct-urgent:${ids.root}`, '1'));
  assert.equal(await sendInstruction(h.store, ids.root, ids.agent, '   ', true), undefined);
  assert.equal(h.client.sent.length, 0);
  const outcome = sendInstruction(h.store, ids.root, ids.agent, '马上改', true);
  const sent = h.client.sent[0];
  assert.equal(sent?.name, 'agent.instruct');
  assert.deepEqual(sent?.params, { agentId: ids.agent, text: '马上改', target: { taskId: ids.root }, urgent: true });
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await outcome)?.ok, true);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.drafts[`instruct-urgent:${ids.root}`], undefined);
});

test('[E-01] 补充指示：你的原话，旁边写“Agent 看到了”或“还没看到”', () => {
  const html = render(world({ ...base, instructions: {
    4: instruction(4, '只看 docs 目录', { includedIn: { callId: 'mcl_1' as never, seq: 5 } }),
    7: instruction(7, '别动 README'),
  } }));
  assert.match(html, /只看 docs 目录/);
  assert.match(html, /别动 README/);
  assert.match(html, /检索员看到了/);
  assert.match(html, /检索员还没看到/);
  assert.equal((html.match(/data-seen="true"/g) ?? []).length, 1);
  assert.equal((html.match(/data-seen="false"/g) ?? []).length, 1);
});

test('[E-01] 带附言的审批答复算指示，标明是批准时附的话', () => {
  const html = render(world({ ...base, instructions: { 4: instruction(4, '这次可以，下次先问我', { kind: 'approval_note' }) } }));
  assert.match(html, /批准时附的话/);
  assert.match(html, /这次可以，下次先问我/);
});

test('[E-01] 在沙箱外运行才标出来；失败原因只写核实过的中文，不写页面原文（Z-507）', () => {
  const outside = { ...toolCall(1, 4, 'failed', A1), sandbox: 'none' as const, failure: { kind: 'secret_in_env', started: false } };
  const inside = { ...toolCall(2, 5, 'failed', A1), sandbox: 'enforce' as const, failure: { kind: 'timeout', started: true } };
  const unknown = { ...toolCall(3, 6, 'failed', A1), failure: { kind: 'io_error', started: true, outcome: 'unknown' as const } };
  const html = render(world({
    ...base, assignments: { [A1]: assignment(1, 2, 'running') },
    toolCalls: { [ids.call(1)]: outside, [ids.call(2)]: inside, [ids.call(3)]: unknown },
  }));
  const row = (n: number): string => html.split('</li>').find((part) => part.includes(`读取样例文件 ${n}<`)) ?? '';
  assert.match(row(1), /data-test="chat\.tool\.sandbox"[^>]*>在沙箱外运行</);
  assert.match(row(1), /data-test="chat\.tool\.failure"[^>]*>命令没启动：命令行或环境里有本产品自己的令牌</);
  assert.doesNotMatch(row(1), /来自页面/);
  assert.doesNotMatch(row(2), /在沙箱外运行|chat\.tool\.failure/);
  assert.match(row(3), /data-test="chat\.tool\.failure"[^>]*>结果未知</);
  assert.doesNotMatch(html, /包装进程没了|页面原文/);
});
