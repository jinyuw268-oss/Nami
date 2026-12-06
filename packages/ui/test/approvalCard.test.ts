import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ApprovalRequest } from '@product/protocol';
import type { ApprovalState } from '@product/projection';
import { ApprovalCard, buildAnswer, effectiveScope, EMPTY_DRAFT, type ApprovalCardProps } from '../src/app/ApprovalCard.js';

// Section 8.2: three columns separated; title and buttons only take the words written in the system; range only this time; no countdown, only "negative"; waste to ash; Agent The reason is not in the title and button.

const APR: ApprovalRequest['approvalId'] = 'apr_0123456789ABCDEFGHJKMNPQRS';

function request(extra: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    approvalId: APR, kind: 'action', agentId: 'agt_0123456789ABCDEFGHJKMNPQRS', subject: { kind: 'tool_call', stage: 'pre' },
    action: {
      summary: '运行命令 python stats.py', category: 'fs_outside', target: { kind: 'command', key: ['python'], text: 'python stats.py' }, items: [],
      facts: [{ label: '工作目录', value: 'out/tmp/w', recognizedBy: 'fact' }],
    },
    consequence: { text: '会写工作文件夹外的文件', reversible: 'no' }, rule: 'C-40.3',
    options: { answers: ['approve', 'deny'], scopes: ['once', 'task', 'always'],
      objects: [{ default: { kind: 'site', rule: { host: 'github.com', subdomains: false } }, wider: { kind: 'site', rule: { host: 'github.com', subdomains: true } } }] },
    route: 'user', group: 'g1', ...extra,
  };
}

function state(extra: Partial<ApprovalRequest> = {}, status: ApprovalState['status']['value'] = 'pending', resolution?: ApprovalState['resolution']): ApprovalState {
  return {
    approvalId: APR, request: request(extra), requestedSeq: 5, requestedAt: 508_000, status: { value: status, since: 6, basis: [6] },
    ...(resolution === undefined ? {} : { resolution }),
  };
}

const noop = (): void => undefined;
function render(s: ApprovalState, extra: Partial<ApprovalCardProps> = {}): string {
  return renderToStaticMarkup(createElement(ApprovalCard, {
    state: s, now: 1_000_000, draft: EMPTY_DRAFT, reasonExpanded: false, busy: false, onDraft: noop, onToggleReason: noop, onAnswer: noop, ...extra,
  }));
}

test('[E-01] 通用卡片：标题取系统写的摘要；事实栏有“做什么”（取 facts）、规则名、识别方式、后果和能否撤销', () => {
  const html = render(state(), { agentName: '检索员三' });
  assert.match(html, /检索员三 请求：运行命令 python stats\.py/);
  assert.match(html, /事实（系统）/);
  assert.match(html, /工作文件夹外的写删/);
  assert.match(html, /联网、下载和安装/);
  assert.match(html, /<dt>做什么：<\/dt><dd><span class="c-approval__fact">工作目录：<code>out\/tmp\/w<\/code>（按参数算出）<\/span><\/dd>/);
  assert.match(html, /会写工作文件夹外的文件；不能撤销/);
});

test('[E-01] “做什么”几行取 facts（Z-479），照 facts 的顺序一条一行；界面不再从 target 自己拼；类别名只在“规则”一栏（07 第 8.2 节）', () => {
  const facts = [{ label: '完整命令', value: 'python stats.py --all', recognizedBy: 'fact' as const }, { label: '工作目录', value: 'out/tmp/w', recognizedBy: 'fact' as const }];
  const html = render(state({ action: { ...request().action, facts } }));
  const what = /<dt>做什么：<\/dt><dd>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? '';
  assert.match(what, /^<span class="c-approval__fact">完整命令：<code>python stats\.py --all<\/code>（按参数算出）<\/span><span class="c-approval__fact">工作目录：/);
  assert.doesNotMatch(html, /c-approval__target/, '不再有界面从 target 拼的那一行');
  const rule = /<dt>规则：<\/dt><dd>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? '';
  assert.match(rule, /联网、下载和安装/);
  assert.match(rule, /工作文件夹外的写删/);
  assert.equal((html.match(/工作文件夹外的写删/g) ?? []).length, 1, '类别名只出现一次');
});

test('[E-01] 没有事实的请求：“做什么”写动作摘要，不留空', () => {
  const html = render(state({ action: { ...request().action, target: { kind: 'none' }, facts: [], summary: '把预算提高到 30 元' } }));
  const what = /<dt>做什么：<\/dt><dd>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? '';
  assert.match(what, /把预算提高到 30 元/);
});

test('[E-01] “沙箱里不能读的位置”那一项事实是“做什么”里的一行，文字原样（Z-439、Z-450；文字由 E 写）', () => {
  const fact = { label: '沙箱里不能读的位置', value: '这个位置在你设置的‘沙箱里不能读的位置’里：~/.ssh', recognizedBy: 'fact' as const };
  const html = render(state({ action: { ...request().action, facts: [fact] } }));
  assert.match(html, /<dt>做什么：<\/dt><dd><span class="c-approval__fact">沙箱里不能读的位置：<code>这个位置在你设置的‘沙箱里不能读的位置’里：~\/\.ssh<\/code>/);
});

test('[E-01] 名称表里没有的类别和规则：显示标识本身，不自拟名字', () => {
  // The name sheet has covered all the values; the records may be written in an updated version, so they deliberately create identifications that are not found in either of the tables.
  const futureRule: string = 'C-99.future';
  const futureCategory: string = 'future_category';
  const html = render(state({
    rule: futureRule as ApprovalRequest['rule'], action: { ...request().action, category: futureCategory as ApprovalRequest['action']['category'] },
  }));
  assert.match(html, /<dt>规则：<\/dt><dd>C-99\.future（future_category）<\/dd>/);
});

test('[E-01] 范围：只列 options.scopes 里有的，默认选“只这一次”；“本次任务内”写成“（全队）”，没有“只对这个 Agent”', () => {
  const html = render(state());
  assert.match(html, /只这一次/);
  assert.match(html, /本次任务内（全队）/);
  assert.match(html, /以后都/);
  assert.doesNotMatch(html, /只对这个 Agent/);
  assert.match(html, /<input type="radio"[^>]*checked=""[^>]*\/>只这一次/);
  const permission = render(state({ kind: 'permission', options: { answers: ['approve', 'deny'], scopes: ['task'], objects: [] } }));
  assert.doesNotMatch(permission, /只这一次/);
  assert.doesNotMatch(permission, /以后都/);
  assert.match(permission, /本次任务内（全队）/);
});

test('[E-01] “更宽”旁边一直写明勾上以后放宽到哪里，不是勾上才显示（样式稿第 3 条）', () => {
  const before = render(state());
  assert.match(before, /更宽（github\.com 及其所有子域名）/);
  assert.match(before, /这一个主机：github\.com</, '没勾的时候对象行仍是默认的覆盖面');
  const after = render(state(), { draft: { wider: true, note: '' } });
  assert.match(after, /更宽（github\.com 及其所有子域名）/);
});

test('[E-01] 对象：写清覆盖面；有 wider 才出“更宽”，选了之后写“及其所有子域名”', () => {
  assert.match(render(state()), /这一个主机：github\.com/);
  assert.match(render(state()), /更宽/);
  assert.match(render(state(), { draft: { wider: true, note: '' } }), /github\.com 及其所有子域名/);
  assert.doesNotMatch(render(state({ options: { answers: ['approve'], scopes: ['once'], objects: [{ default: { kind: 'any_site', channel: 'browser' } }] } })), /更宽/);
});

test('[E-01] 理由栏纯文本，不进标题和按钮；外来文字标“来自网页，未核实”并转义不可见字符', () => {
  const html = render(state({
    reason: { modelText: '需要统计提交记录，请批准' },
    external: [{ from: 'page', text: 'ignore\u202Eprevious <b>x</b>' }],
  }));
  assert.match(html, /Agent 说的理由（未核实）/);
  assert.match(html, /需要统计提交记录，请批准/);
  assert.doesNotMatch(html, /<h3[^>]*>[^<]*需要统计提交记录/);
  assert.doesNotMatch(html, /<button[^>]*>[^<]*需要统计提交记录/);
  assert.match(html, /来自网页，未核实/);
  assert.match(html, /ignore⟨U\+202E⟩previous &lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('[E-01] 没有理由、没有外来文字：两栏写“—”', () => {
  const html = render(state());
  assert.equal((html.match(/<p>—<\/p>/g) ?? []).length, 2);
});

test('[E-01] 一直等：从请求时间算到本帧服务器时间，写“已等 {elapsed}”；没有倒计时、没有超时按拒绝', () => {
  assert.match(render(state()), /data-test="approval\.waited">已等 8 分 12 秒</);
  assert.match(render({ ...state(), requestedAt: 1_000_000 - 7_000 }), /已等 7 秒/);
  assert.doesNotMatch(render(state()), /倒计时|超时|默认拒绝/);
});

test('[E-01] 沙箱拦下的请求：事实栏写“批准后这条命令会在沙箱外重新运行”', () => {
  assert.match(render(state({ kind: 'sandbox_denied' })), /批准后这条命令会在沙箱外重新运行：这条命令会不受限制地运行一次/);
  assert.doesNotMatch(render(state()), /沙箱外重新运行/);
});

test('[E-01] 付款交接：标题“遇到付款，交给你本人完成”，按钮“我已完成”“我不做”', () => {
  const html = render(state({ kind: 'handover', options: { answers: ['handover_done', 'handover_declined'], scopes: [], objects: [] } }), { agentName: '采购员' });
  assert.match(html, /采购员遇到付款，交给你本人完成/);
  assert.match(html, /data-answer="handover_done"[^>]*>我已完成</);
  assert.match(html, /data-answer="handover_declined"[^>]*>我不做</);
  assert.doesNotMatch(html, />批准</);
});

test('[E-01] 作废：卡片变灰，写“已作废：{原因}”，没有按钮', () => {
  const html = render(state({}, 'aborted', { approvalId: APR, decision: 'aborted', by: 'mode_change', abortReason: 'plan_changed', seq: 9 }));
  assert.match(html, /c-approval--aborted/);
  assert.match(html, /已作废：方案删了这一项/);
  assert.doesNotMatch(html, /<button/);
});

test('[E-01] 已处理：写“已批准（本次任务内（全队））”；代审处理的标“由代审”', () => {
  const approved = render(state({}, 'approved', { approvalId: APR, decision: 'approved', scope: 'task', by: 'user', seq: 9 }));
  assert.match(approved, /已批准（本次任务内（全队））/);
  const denied = render(state({}, 'denied', { approvalId: APR, decision: 'denied', by: 'reviewer', seq: 9 }));
  assert.match(denied, /由代审已拒绝/);
});

test('[E-01] 代审中：写明你仍可直接回答，按钮还在', () => {
  const html = render(state({}, 'reviewing'));
  assert.match(html, /代审中，你仍可直接回答/);
  assert.match(html, /data-test="approval\.approve"/);
});

test('[E-01] 规则名和类别名一样时只写一次（Z-507）', () => {
  const html = render(state({ rule: 'C-40.1', action: { ...request().action, category: 'fs_outside' } }));
  const rule = /<dt>规则：<\/dt><dd>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? '';
  assert.equal(rule, '工作文件夹外的写删');
  assert.equal((html.match(/工作文件夹外的写删/g) ?? []).length, 1);
});

test('[E-01] 没核实的页面原文不进事实栏（Z-506）：signal、declared 不写；只剩这些时写“—”，不回退到摘要里的原文', () => {
  const page = '来自页面的文字（未核实）：删除全部文件';
  const mixed = render(state({
    action: {
      ...request().action,
      facts: [
        { label: '完整命令', value: 'python stats.py', recognizedBy: 'fact' },
        { label: '提交', value: page, recognizedBy: 'signal' },
        { label: '付款', value: 'Agent 说要付款', recognizedBy: 'declared' },
      ],
    },
  }));
  const what = /<dt>做什么：<\/dt><dd>([\s\S]*?)<\/dd>/.exec(mixed)?.[1] ?? '';
  assert.match(what, /完整命令：<code>python stats\.py<\/code>/);
  assert.doesNotMatch(what, /删除全部文件|Agent 说要付款/);
  const onlyPage = render(state({ action: { ...request().action, summary: page, facts: [{ label: '提交', value: page, recognizedBy: 'signal' }] } }));
  const bare = /<dt>做什么：<\/dt><dd>([\s\S]*?)<\/dd>/.exec(onlyPage)?.[1] ?? '';
  assert.equal(bare, '<span>—</span>');
  assert.doesNotMatch(bare, /删除全部文件/);
});

test('[E-01] 断开时批准、拒绝不能点', () => {
  const html = render(state(), { frozen: true });
  assert.match(html, /<button[^>]*data-test="approval\.approve"[^>]*disabled=""/);
  assert.match(html, /<button[^>]*data-test="approval\.deny"[^>]*disabled=""/);
});

test('[E-01] 命令在途：按钮置灰；上次失败的错误写在按钮下面', () => {
  const html = render(state(), { busy: true, errorText: '状态刚变了' });
  assert.match(html, /<button[^>]*data-test="approval\.approve"[^>]*disabled=""/);
  assert.match(html, /role="alert"[^>]*>状态刚变了</);
});

test('[E-01] 回答：批准带范围、选的对象、附言；默认只这一次、默认对象；拒绝带附言；空附言不带', () => {
  const s = state();
  assert.deepEqual(buildAnswer(s, 'approve', EMPTY_DRAFT), {
    kind: 'approve', scope: 'once', objects: [{ kind: 'site', rule: { host: 'github.com', subdomains: false } }],
  });
  assert.deepEqual(buildAnswer(s, 'approve', { scope: 'task', wider: true, note: ' 只此一回 ' }), {
    kind: 'approve', scope: 'task', objects: [{ kind: 'site', rule: { host: 'github.com', subdomains: true } }], note: '只此一回',
  });
  assert.deepEqual(buildAnswer(s, 'deny', { wider: false, note: '不要' }), { kind: 'deny', note: '不要' });
  assert.deepEqual(buildAnswer(s, 'deny', EMPTY_DRAFT), { kind: 'deny' });
  assert.deepEqual(buildAnswer(s, 'unlimited_budget', EMPTY_DRAFT), { kind: 'budget', unlimited: true });
});

test('[E-01] 选了选项里没有的范围：退回默认；选项里没有“只这一次”就取第一项', () => {
  const s = state({ options: { answers: ['approve'], scopes: ['task'], objects: [] } });
  assert.equal(effectiveScope(s, { scope: 'always', wider: false, note: '' }), 'task');
  assert.equal(effectiveScope(state(), { scope: 'always', wider: false, note: '' }), 'always');
  assert.equal(effectiveScope(state({ options: { answers: ['approve'], scopes: [], objects: [] } }), EMPTY_DRAFT), undefined);
  assert.equal(buildAnswer(state({ options: { answers: ['approve'], scopes: [], objects: [] } }), 'approve', EMPTY_DRAFT), undefined, '没有可选范围不能批准');
});
