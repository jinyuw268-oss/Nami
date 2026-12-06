// 05 The three groups at the end of section 14 are: the same result of the same input; no authorization will turn a refusal into a release; each category x each slotting level of 4.3 is not released (see table 2).I-09).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_CATEGORIES, type ApprovalMode, type ClassifiedAction, type GrantMatcher } from '@product/protocol';
import type { PolicyInput, PolicyView } from '@product/contracts';
import { decide } from '../src/pure/decide.js';
import { loadCases } from './cases.js';

const MODES: readonly ApprovalMode[] = ['read_only', 'workspace_auto', 'full_access'];

// The various authorized objects for this action: command keys for the same category, paths, websites, software, external tools, outward movement, plus "any website."
function matchersFor(action: ClassifiedAction): GrantMatcher[] {
  const { category, target } = action;
  const out: GrantMatcher[] = [{ kind: 'any_site', channel: 'browser' }];
  if (target.kind === 'command') out.push({ kind: 'command', category, key: target.key });
  if (target.kind === 'path') {
    for (const c of ['fs_outside', 'fs_delete', 'secrets', 'system_config', 'auto_exec_config', 'sandbox_escape'] as const) {
      out.push({ kind: 'path', category: c, root: '/', subtree: true, ops: ['read', 'write', 'delete'] });
    }
  }
  if (target.kind === 'site') out.push({ kind: 'site', rule: { host: target.host, subdomains: true, ports: [target.port] } });
  if (target.kind === 'app') out.push({ kind: 'app', app: target.app, matchSigner: false });
  if (target.kind === 'mcp') for (const c of ['mcp_connect', 'mcp_write'] as const) out.push({ kind: 'mcp', category: c, serverId: target.serverId });
  if (target.kind === 'outward' && (category === 'send' || category === 'publish' || category === 'submit')) {
    out.push({ kind: 'outward', category, channel: target.channel, to: target.to });
  }
  return out;
}

function withGrants(view: PolicyView, matchers: readonly GrantMatcher[]): PolicyView {
  const grants = matchers.map((matcher, i) => ({
    grantId: `grt_${String(90000 + i).padStart(26, '0')}` as const, kind: matcher.kind === 'site' || matcher.kind === 'any_site' ? 'site' as const : matcher.kind === 'app' ? 'desktop_app' as const : 'action' as const,
    scope: 'always' as const, matcher, appliesTo: 'team' as const, origin: { kind: 'settings' as const },
  }));
  return { ...view, grants: [...view.grants, ...grants] };
}

test('同一输入两次判定结果相同', () => {
  for (const [name, c] of loadCases()) {
    const first = decide(c.input, c.view);
    const again = decide(structuredClone(c.input), structuredClone(c.view));
    assert.deepEqual(again, first, name);
  }
});

test('任何授权都不会把拒绝变成放行：每个用例在三档下加上能对上它每个动作的授权', () => {
  for (const [name, c] of loadCases()) {
    for (const mode of MODES) {
      const view = { ...c.view, mode };
      const before = decide(c.input, view);
      if (before.decision !== 'deny') continue;
      const after = decide(c.input, withGrants(view, before.actions.flatMap(matchersFor)));
      assert.equal(after.decision, 'deny', `${name}（${mode}）`);
    }
  }
});

test('I-09：4.3 的每个类别 × 每个档位，有没有授权，C-41 两类都只是拒绝或交给你', () => {
  const base = loadCases().get('05 第 14 节第 1 条');
  if (base === undefined) assert.fail('缺第 1 条用例');
  for (const category of ACTION_CATEGORIES) {
    for (const mode of MODES) {
      const input: PolicyInput = {
        ...base.input,
        subject: {
          kind: 'tool_call', toolCallId: 'tcl_00000000000000000000000009', tool: 'probe', providerTrust: 'builtin', baseCategory: category,
          facts: { tool: 'probe', category, readOnly: false, summary: category }, argsHash: '0'.repeat(64),
        },
      };
      const view = { ...base.view, mode };
      for (const v of [view, withGrants(view, [{ kind: 'command', category, key: ['probe'] }])]) {
        const verdict = decide(input, v);
        assert.equal(verdict.category, category, `${category}（${mode}）`);
        if (category === 'payment') assert.equal(verdict.decision, 'handover', `${category}（${mode}）`);
        if (category === 'catastrophic') assert.equal(verdict.decision, 'deny', `${category}（${mode}）`);
      }
    }
  }
});
