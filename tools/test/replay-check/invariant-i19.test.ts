// I-19 (01 Section 2.2, 10): All incidents written by third party plugins external, a trusted third party in a protected position can write observed;
// model It only appears on the type of catalogue allowed. Both are in the good record; each one is changed to the bad record.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coreEventCatalog, type EventEnvelope } from '@product/protocol';
import type { VerifyRecord } from '../../replay-check/record.js';
import { invariant } from '../../replay-check/src/invariants/I-19.js';

const ASSEMBLY = { source: 'data_dir' as const, revision: 1, drift: false };

function record(events: readonly EventEnvelope[]): VerifyRecord {
  const last = events.at(-1)?.seq ?? 1;
  return {
    source: { kind: 'export', path: 'out/tmp/i19' }, mode: 'final', events,
    runs: [{ seqRange: [events[0]?.seq ?? 1, last], start: { seq: 0, hash: '' }, lastHash: 'ab' }],
  };
}

function event(seq: number, extra: Partial<EventEnvelope>): EventEnvelope {
  return {
    seq, id: `evt_${String(seq).padStart(26, '0')}`, ts: 1000 * seq, type: 'service.stopping', v: 1, provenance: 'observed',
    source: { plugin: 'builtin.service', version: '0.1.0' }, actor: { kind: 'system', module: 'service' },
    scope: {}, data: { reason: 'user' }, hash: 'ab', ...extra,
  };
}

function started(crm: { trust: 'third_party' | 'trusted'; protected: boolean; state: 'active' | 'unavailable' } = {
  trust: 'third_party', protected: false, state: 'active',
}): EventEnvelope {
  return event(1, {
    type: 'service.started',
    data: {
      version: '0.0.0', mode: 'standalone', catalogVersion: 'c', projectionVersion: 'p',
      components: {
        components: [
          { slot: 'models', plugin: 'com.example.crm', version: '1.0.0', builtin: false, ...crm },
          { slot: 'gateway', plugin: 'com.example.gw', version: '1.0.0', trust: 'trusted', builtin: false, protected: true, state: 'active' },
        ],
        assembly: ASSEMBLY,
      },
    },
  });
}

/** Inline model Third party.external, trusted and in protected positions observed. */
function good(): EventEnvelope[] {
  return [
    started(),
    event(2, {
      type: 'agent.status_claimed', provenance: 'model', source: { plugin: 'builtin.runtime', version: '0.1.0' },
      actor: { kind: 'system', module: 'runtime' }, data: {},
    }),
    event(3, {
      provenance: 'external', source: { plugin: 'com.example.crm', version: '1.0.0' },
      actor: { kind: 'plugin', pluginId: 'com.example.crm' },
    }),
    event(4, {
      provenance: 'observed', source: { plugin: 'com.example.gw', version: '1.0.0' },
      actor: { kind: 'plugin', pluginId: 'com.example.gw' },
    }),
  ];
}

test('[I-19] 好记录：内置、第三方 external、受信受保护位置的 observed 都不报', () => {
  assert.deepEqual(invariant.check(record(good()))?.violations, []);
});

test('[I-19] 坏记录：第三方写了非 external', () => {
  const events = good();
  const third = events[2];
  assert.ok(third);
  events[2] = { ...third, provenance: 'observed' };
  const violations = invariant.check(record(events))?.violations ?? [];
  assert.deepEqual(violations.map((v) => v.seq), [3]);
  assert.match(violations[0]?.message ?? '', /external/);
});

test('[I-19] 坏记录：model 出现在目录不允许的类型上', () => {
  const events = good();
  const first = events[0];
  assert.ok(first);
  events[0] = { ...first, provenance: 'model' };
  const violations = invariant.check(record(events))?.violations ?? [];
  assert.ok(violations.some((v) => v.seq === 1));
  assert.match(violations.find((v) => v.seq === 1)?.message ?? '', /model/);
});

test('[I-19] 目录目前只允许 agent.status_claimed 写 model（01 第 10 节）', () => {
  const allowed = coreEventCatalog.types.filter((type) => coreEventCatalog.get(type)?.provenance.includes('model'));
  assert.deepEqual(allowed, ['agent.status_claimed']);
});

test('[I-19] 受信但没担任受保护位置、或位置不是活动的：observed 仍报', () => {
  const idle = good();
  idle[0] = started({ trust: 'trusted', protected: false, state: 'active' });
  const third = idle[2];
  assert.ok(third);
  idle[2] = { ...third, provenance: 'observed' };
  assert.deepEqual(invariant.check(record(idle))?.violations.map((v) => v.seq), [3]);

  const down = good();
  down[0] = started({ trust: 'trusted', protected: true, state: 'unavailable' });
  const again = down[2];
  assert.ok(again);
  down[2] = { ...again, provenance: 'observed' };
  assert.deepEqual(invariant.check(record(down))?.violations.map((v) => v.seq), [3]);
});

test('[I-19] 没看到 service.started 的组件报告：不知道是不是例外，不报第三方这一条', () => {
  const only = event(1, {
    provenance: 'observed', source: { plugin: 'com.example.crm', version: '1.0.0' },
    actor: { kind: 'plugin', pluginId: 'com.example.crm' },
  });
  assert.deepEqual(invariant.check(record([only]))?.violations, []);
});
