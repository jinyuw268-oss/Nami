import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '@product/client';
import { eventEnvelope, parseJson, type AgentId, type EventEnvelope, type PlanItem } from '@product/protocol';
import { PlanCard } from '../src/app/PlanCard.js';
import { diffRevision, leadNotes, type PlanFact } from '../src/store/select/planCard.js';
import { flush, started } from './support/storeHarness.js';
import { toyEvent } from './support/toyWorld.js';

// Section 5.3: Revision of differences, change of line for supervisor, preview of when to retake privileges.

const AGENT = 'agt_0123456789ABCDEFGHJKMNPQRS' as AgentId;
const PLAN = 'pln_0123456789ABCDEFGHJKMNPQRS';

function item(itemId: string, title: string, brief = title): PlanItem {
  return {
    itemId, title, brief, assignee: { kind: 'existing', agentId: AGENT }, layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'out', name: title, kind: 'file', origin: 'new', required: true }], provider: 'builtin',
  };
}

const page = item('page', '写页面');
const docs = item('docs', '写说明');
const check = item('check', '写检查');
const pageChanged = item('page', '写页面', '改过说明');

const facts: PlanFact[] = [
  { type: 'plan.proposed', ts: 1_000, revision: 1, items: [page, docs] },
  {
    type: 'plan.revised', ts: 2_000, revision: 2, items: [pageChanged, check], reason: { modelText: '删掉说明', truncated: false },
    changes: [{ op: 'remove', itemId: 'docs' }, { op: 'add', item: check }, { op: 'update', itemId: 'page', set: { brief: '改过说明' } }],
  },
  { type: 'plan.confirmed', ts: 1_500, revision: 1, by: 'user' },
  { type: 'plan.confirmed', ts: 3_000, revision: 2, by: 'lead' },
];

test('[P2-13] 修订差异：新增、删掉、改过的字段', () => {
  const rows = diffRevision(facts, 2);
  assert.deepEqual(rows.map((row) => [row.itemId, row.mark, [...row.fields]]), [
    ['page', 'changed', ['brief']],
    ['docs', 'removed', []],
    ['check', 'added', []],
  ]);
  assert.equal(diffRevision(facts, 1).every((row) => row.mark === 'same'), true);
});

test('[P2-13] 只有主管生效的修订记一行，你确认的不标主管中途', () => {
  const notes = leadNotes(facts);
  assert.equal(notes.length, 1);
  assert.equal(notes[0]?.revision, 2);
  assert.equal(notes[0]?.added, 1);
  assert.equal(notes[0]?.removed, 1);
  assert.equal(notes[0]?.changed, 1);
  assert.deepEqual(notes[0]?.reason, { modelText: '删掉说明', truncated: false });
});

test('[P2-13] 卡片画出差异、主管中途改了，以及取到的权限预览', () => {
  const html = renderToStaticMarkup(createElement(PlanCard, {
    revision: 2, status: 'active', leadRevisions: 1, formatTime: () => '10:05',
    rows: diffRevision(facts, 2), notes: leadNotes(facts),
    preview: { kind: 'ready', clipped: [{ itemId: 'check', fields: ['layers', 'maxMode'] }], sites: ['example.com'] },
  }));
  assert.match(html, /data-test="plan\.card"/);
  assert.match(html, /主管的拆分方案 · 第 2 版 · 已开工 · 主管中途改过 1 次/);
  assert.match(html, /data-item="check"[^>]*data-diff="added"/);
  assert.match(html, /data-item="docs"[^>]*data-diff="removed"/);
  assert.match(html, /data-item="page"[^>]*data-diff="changed"/);
  assert.match(html, /data-field="brief"/);
  assert.match(html, /主管中途改了：第 2 版 · 10:05 · 加了 1 项、删了 1 项、改了 1 项/);
  assert.match(html, /data-test="plan\.reason"/);
  assert.match(html, /确认后这些 Agent 的权限会被压回到主管的范围：check（层、档位）/);
  assert.match(html, /确认方案即允许本任务访问：example.com/);
  assert.match(html, /主管汇总交付/);
});

test('[P2-13] 重取期间、404、409 都不显示上一次的预览', () => {
  for (const preview of [
    { kind: 'loading' as const },
    { kind: 'absent' as const },
    { kind: 'waiting' as const },
  ]) {
    const html = renderToStaticMarkup(createElement(PlanCard, {
      revision: 2, status: 'awaiting_confirmation', leadRevisions: 0, formatTime: () => '10:05',
      rows: [], notes: [], preview,
    }));
    assert.equal(html.includes('old.example'), false);
    assert.equal(html.includes('权限会被压回'), false);
    assert.match(html, new RegExp(`data-preview="${preview.kind}"`));
  }
});

function modeChanged(seq: number): EventEnvelope {
  const text = `{"seq":${seq},"id":"evt_${String(seq).padStart(26, '0')}","ts":${1_000_000 + seq},"type":"policy.mode_changed","v":1,"provenance":"observed",`
    + '"source":{"plugin":"test.toy","version":"0.0.0"},"actor":{"kind":"system","module":"toy"},"scope":{},"data":{"from":"read_only","to":"workspace_auto"},'
    + `"hash":"${'0'.repeat(64)}"}`;
  const parsed = parseJson(text, eventEnvelope);
  if (!parsed.ok) throw new Error(`档位事件不合格：${JSON.stringify(parsed.issues)}`);
  return parsed.value;
}

test('[P2-13][Z-397] 打开卡片取预览；档位变了再取；重取未完成不留上一次；409 等新版，404 不显示', async () => {
  const h = await started();
  let previewCalls = 0;
  let release: ((value: unknown) => void) | undefined;
  h.client.answer = (name) => {
    if (name === 'models.list') return [];
    if (name === 'events.list') return { events: [], headSeq: 2 };
    if (name !== 'plan.preview') throw new Error(`不该查询 ${name}`);
    previewCalls += 1;
    if (previewCalls === 1) return { sites: [{ host: 'a.example', subdomains: false }], problems: [], clipped: [{ itemId: 'page', fields: ['layers'] }] };
    if (previewCalls === 2) return new Promise((resolve) => { release = resolve; });
    if (previewCalls === 3) throw new ApiError({ code: 'plan.revision_mismatch', status: 409, message: '版本不对', retryable: false });
    throw new ApiError({ code: 'not_found', status: 404, message: '没有', retryable: false });
  };
  h.store.watchPlan({ planId: PLAN, revision: 1 });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().planCard.preview, 'loading');
  await flush();
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().planCard.preview, 'ready');
  assert.match(renderCard(h), /a\.example/);

  h.stream.emit({ kind: 'event', event: modeChanged(3) });
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().planCard.preview, 'loading');
  assert.equal(renderCard(h).includes('a.example'), false, '重取期间不拿上一次冒充');
  release?.({ sites: [], problems: [], clipped: [{ itemId: 'page', fields: ['maxMode'] }] });
  await flush();
  h.env.runFrame();
  assert.match(renderCard(h), /档位/);

  h.store.watchPlan({ planId: PLAN, revision: 2 });
  await flush();
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().planCard.preview, 'waiting');
  assert.equal(renderCard(h).includes('档位'), false);
  const before = previewCalls;
  h.stream.emit({ kind: 'event', event: toyEvent(4) });
  h.stream.emit({ kind: 'event', event: modeChanged(5) });
  await flush();
  assert.equal(previewCalls, before, '409 之后等新的一版，档位变化不再用旧修订号重取');

  h.store.watchPlan({ planId: PLAN, revision: 3 });
  await flush();
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().planCard.preview, 'absent');
  assert.equal(renderCard(h).includes('权限会被压回'), false);
  h.store.stop();
  h.clock.dispose();
});

function renderCard(h: Awaited<ReturnType<typeof started>>): string {
  const slot = h.store.getSnapshot().planCard;
  return renderToStaticMarkup(createElement(PlanCard, {
    revision: slot.watch?.revision ?? 1, status: 'awaiting_confirmation', leadRevisions: 0, formatTime: () => '10:05',
    rows: slot.diffs, notes: slot.notes,
    preview: slot.preview === 'ready' ? { kind: 'ready', clipped: slot.clipped, sites: slot.sites } : { kind: slot.preview === 'idle' ? 'loading' : slot.preview },
  }));
}
