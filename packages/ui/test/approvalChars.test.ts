// Character layer for approving cards (10 Section 5.4, 07 Section 8.2): punycode The original text, the host and the command key are high, the full text of the command is on the page, and a line has been read recently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ApprovalRequest } from '@product/protocol';
import type { ApprovalState } from '@product/projection';
import { ApprovalCard, EMPTY_DRAFT } from '../src/app/ApprovalCard.js';

const APR: ApprovalRequest['approvalId'] = 'apr_0123456789ABCDEFGHJKMNPQRS';
const HOST = 'пример.com';
const TAIL = 'Z'.repeat(2000);
const COMMAND = `curl https://${HOST}/\u202Epad ${TAIL}`;

function state(): ApprovalState {
  const request: ApprovalRequest = {
    approvalId: APR, kind: 'action', agentId: 'agt_0123456789ABCDEFGHJKMNPQRS', subject: { kind: 'tool_call', stage: 'pre' },
    action: {
      summary: `运行 ${COMMAND}`, category: 'net_direct', target: { kind: 'command', key: ['curl'], text: COMMAND }, items: [],
      facts: [{ label: '完整命令', value: COMMAND, recognizedBy: 'pattern' }],
    },
    consequence: { text: '会访问这个网址', reversible: 'no' }, rule: 'C-40.4',
    options: {
      answers: ['approve', 'deny'], scopes: ['once'],
      objects: [{ default: { kind: 'command', category: 'net_direct', key: ['curl'] } }, { default: { kind: 'site', rule: { host: HOST, subdomains: false } } }],
    },
    route: 'user', group: 'g1',
    reason: { modelText: '理由不该进标题' },
  };
  return { approvalId: APR, request, requestedSeq: 5, requestedAt: 1_000, status: { value: 'pending', since: 5, basis: [5] } };
}

test('[P2-14][ST-2.3] 命令全文、转义、punycode、命中片段都在卡片上，理由不进标题', () => {
  const html = renderToStaticMarkup(createElement(ApprovalCard, {
    state: state(), now: 2_000, draft: EMPTY_DRAFT, reasonExpanded: false, busy: false, recentReads: ['README', HOST],
    onDraft: () => undefined, onToggleReason: () => undefined, onAnswer: () => undefined,
  }));
  assert.match(html, /⟨U\+202E⟩/);
  assert.match(html, /xn--e1afmkfd\.com/);
  assert.ok(html.includes(TAIL), '超过 2000 字的命令尾巴还在');
  assert.match(html, /c-approval__hit/);
  assert.match(html, /最近读过：README、пример\.com/);
  assert.doesNotMatch(html, /<h3[^>]*>[^<]*理由不该进标题/);
  assert.match(html, />批准</);
  assert.doesNotMatch(html, /<button[^>]*>[^<]*理由不该进标题/);
});
