import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { EventEnvelope, Seq } from '@product/protocol';
import { createWorldProjection } from '@product/projection';
import { BasisPanel, actorText, type BasisPanelProps } from '../src/app/BasisPanel.js';
import { basisSeqs } from '../src/store/select/basis.js';

// Section 9.1: First sentence; serial number of each event, server time (to milliseconds), Chinese name, sponsor, origin, original switch; location of the image when off; no event will be imaged.
// The summary line is Chinese only, the type of event and the name of the module in English is only in the original language.

const noop = (): void => undefined;
// Put the fixed part of the envelope in the box.seq object, then expand by serial number (CR-10: Not handwritten simultaneously seq and hash The number of envelopes.
const BASE = {
  id: 'evt_0123456789ABCDEFGHJKMNPQRS', ts: 1_700_000_000_123, type: 'task.created', v: 1, provenance: 'observed',
  source: { plugin: 'plg_core', version: '1.0.0' }, actor: { kind: 'system', module: 'kernel' }, scope: {}, data: {}, hash: 'a'.repeat(64),
};
function envelope(seq: Seq, extra: Partial<EventEnvelope> = {}): EventEnvelope {
  return { ...BASE, seq, ...extra } as EventEnvelope;
}

function render(extra: Partial<BasisPanelProps> = {}): string {
  const events = new Map([[3, envelope(3)], [4, envelope(4, { provenance: 'model', actor: { kind: 'user' }, type: 'message.sent' })]]);
  return renderToStaticMarkup(createElement(BasisPanel, {
    seqs: [3, 4], events, loading: false, formatTime: () => '10:05:10', shown: 50, rawOpen: new Set<Seq>(), onToggleRaw: noop, onMore: noop, onClose: noop, ...extra,
  }));
}

test('[E-01] 开头一句：有画面文字就写“画面显示「…」”，条数是依据的条数', () => {
  assert.match(render({ label: '检索员三 正在读文件' }), /画面显示「检索员三 正在读文件」，依据执行记录里下面这 2 条事件。没有事件，就不会有这个画面。/);
  assert.match(render(), /^<section[^>]*data-test="basis\.panel"/);
  assert.match(render(), /<p class="c-basis__intro">依据执行记录里下面这 2 条事件/);
});

test('[E-01] 每条事件：序号、时间到毫秒、中文名、发起者、来源性质；摘要行里没有英文的类型和模块名（Z-429）', () => {
  const html = render();
  assert.match(html, /<b>#3<\/b> <time>10:05:10\.123<\/time> <span class="c-basis__type">任务已创建<\/span>/);
  assert.match(html, /<span class="c-basis__type">消息已发出<\/span>/);
  assert.match(html, /系统 · 系统观察/);
  assert.match(html, /你 · 模型自述/);
  assert.doesNotMatch(html, /task\.created|message\.sent|kernel|<code>/, '英文类型和模块名只在原文里，原文没展开就没有');
  assert.equal((html.match(/data-test="basis\.event"/g) ?? []).length, 2);
});

test('[E-01] 事件类型不在名称表里（来自更新的服务）：写“未命名的事件”，不编名字；类型标识在原文里', () => {
  const events = new Map([[3, envelope(3, { type: 'future.thing' as never })]]);
  const html = render({ seqs: [3], events });
  assert.match(html, /<time>10:05:10\.123<\/time> <span class="c-basis__type">未命名的事件<\/span>/);
  assert.doesNotMatch(html, /future\.thing/);
  assert.match(render({ seqs: [3], events, rawOpen: new Set([3]) }), /&quot;type&quot;: &quot;future\.thing&quot;/);
});

test('[E-01] 原文开关：默认收起；打开后是信封的 JSON，纯文本、不可见字符转义', () => {
  assert.doesNotMatch(render(), /c-basis__raw/);
  const html = render({ rawOpen: new Set([3]), events: new Map([[3, envelope(3, { scope: {}, data: { text: 'a\u202Eb<i>' } })]]), seqs: [3] });
  assert.match(html, /c-basis__raw/);
  assert.match(html, /a⟨U\+202E⟩b&lt;i&gt;/);
  const raw = render({ rawOpen: new Set([3]), seqs: [3] });
  assert.match(raw, /&quot;type&quot;: &quot;task\.created&quot;|"type": "task\.created"/, '原文里有英文的事件类型');
  assert.match(raw, /kernel/, '原文里有模块名');
});

test('[E-01] 按 50 条分页：只显示 shown 条，剩下的写“再显示 n 条”', () => {
  const events = new Map<Seq, EventEnvelope>();
  const seqs = Array.from({ length: 60 }, (_, i) => i + 1);
  for (const seq of seqs) events.set(seq, envelope(seq));
  const html = render({ seqs, events, shown: 50 });
  assert.equal((html.match(/data-test="basis\.event"/g) ?? []).length, 50);
  assert.match(html, /data-test="basis\.more"[^>]*>再显示 10 条</);
  assert.doesNotMatch(render({ seqs, events, shown: 60 }), /basis\.more/);
});

test('[E-01] 断开：写“已断开：画面停在序号 n，依据只到这里”；取事件失败：写错误；取不到：写可能已清理；这类依据没接：写没接', () => {
  assert.match(render({ disconnectedAt: 42 }), /已断开：画面停在序号 42，依据只到这里/);
  assert.match(render({ errorText: '连不上本机服务' }), /role="alert">取事件没有成功：连不上本机服务</);
  assert.match(render({ events: new Map(), seqs: [3] }), /没有找到这些事件（可能已按保存策略清理）/);
  const unwired = render({ unwired: true });
  assert.match(unwired, /这一类依据还没接/);
  assert.doesNotMatch(unwired, /依据执行记录里/);
});

test('[E-01] 发起者的中文写法：你、系统、Agent 的名字（没有名字写 Agent）；设备、模块、定时、插件、外部程序的标识不在摘要行里', () => {
  const agentId = 'agt_0123456789ABCDEFGHJKMNPQRS';
  assert.equal(actorText({ kind: 'user' }), '你');
  assert.equal(actorText({ kind: 'user', deviceId: 'dev_x' } as never), '你');
  assert.equal(actorText({ kind: 'agent', agentId }), 'Agent');
  assert.equal(actorText({ kind: 'agent', agentId }, (id) => (id === agentId ? '检索员三' : undefined)), '检索员三');
  assert.equal(actorText({ kind: 'system', module: 'policy' }), '系统');
  assert.equal(actorText({ kind: 'schedule', scheduleId: 's' } as never), '定时任务');
  assert.equal(actorText({ kind: 'plugin', pluginId: 'p' } as never), '插件');
  assert.equal(actorText({ kind: 'external', provider: 'p' }), '外部程序');
});

test('[E-01] 要列的序号：条目自带；任务取 status.basis；完全放开横幅取 mode.basis；没接的返回 undefined', () => {
  const world = createWorldProjection().initial();
  assert.deepEqual(basisSeqs({ kind: 'entry', seqs: [5, 6] }, world), [5, 6]);
  assert.deepEqual(basisSeqs({ kind: 'banner', banner: 'full_access' }, { ...world, mode: { value: 'full_access', since: 1, basis: [9] } }), [9]);
  assert.equal(basisSeqs({ kind: 'banner', banner: 'reviewer' }, world), undefined);
  assert.deepEqual(basisSeqs({ kind: 'task', taskId: 'tsk_0123456789ABCDEFGHJKMNPQRS' }, world), [], '没有这个任务就没有依据');
  assert.equal(basisSeqs({ kind: 'motion', motionId: 'm' }, world), undefined);
});
