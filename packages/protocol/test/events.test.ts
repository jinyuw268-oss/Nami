// Consistency of the core catalogue as a whole (01 Section 2.5, 3.1): check every type registered, and one field file is added.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG_VERSION, CORE_EVENT_SPECS, PRODUCER_MODULES, coreEventCatalog, schemasAtPath } from '../src/index.js';

// 01 Section 3.1: Fields - Chapter of attribution.
const OWNER_OF_DOMAIN: ReadonlyMap<string, string> = new Map([
  ...['service', 'journal', 'blob'].map((d) => [d, '01'] as const),
  ['plugin', '02'],
  ...['model', 'usage', 'provider', 'secret'].map((d) => [d, '03'] as const),
  ...['plan', 'task', 'assignment', 'artifact', 'handoff', 'message', 'agent', 'team', 'memory', 'schedule', 'intervention', 'tool', 'mcp', 'skill']
    .map((d) => [d, '04'] as const),
  ...['policy', 'approval', 'grant'].map((d) => [d, '05'] as const),
  ...['computer', 'browser', 'desktop', 'helper', 'sandbox'].map((d) => [d, '06'] as const),
  ...['device', 'api', 'settings'].map((d) => [d, '08'] as const),
  ['avatar', '09'],
]);
// 01 Exceptions in brackets in section 3.1.
const OWNER_EXCEPTIONS: ReadonlyMap<string, string> = new Map([['service.owner_confirm_declined', '02']]);
// 01 Section 2.5"durable The default."
const NOT_DURABLE = ['model.output_delta', 'model.output_resumed', 'model.output_stalled', 'tool.output_delta'];

test('[CR-11] 核心目录：带版本，类型不重复、按名字排序，与各领域的说明一一对应', () => {
  assert.equal(coreEventCatalog.version, CATALOG_VERSION);
  const types = CORE_EVENT_SPECS.map((spec) => spec.type);
  assert.equal(new Set(types).size, types.length);
  assert.deepEqual(coreEventCatalog.types, [...types].sort());
  for (const spec of CORE_EVENT_SPECS) assert.equal(coreEventCatalog.get(spec.type), spec);
});

test('[CR-11] 核心目录：都是核心领域的类型，归属章与 01 第 3.1 节一致', () => {
  for (const spec of CORE_EVENT_SPECS) {
    const domain = spec.type.slice(0, spec.type.indexOf('.'));
    assert.ok(OWNER_OF_DOMAIN.has(domain), `${spec.type}：领域不在 01 第 3.1 节`);
    assert.equal(spec.owner, OWNER_EXCEPTIONS.get(spec.type) ?? OWNER_OF_DOMAIN.get(domain), spec.type);
  }
});

test('[CR-11] 核心目录：产生者都是 01 第 2.5 节的模块名，来源性质不为空；只有四种不必等落盘', () => {
  const modules: ReadonlySet<string> = new Set(PRODUCER_MODULES);
  for (const spec of CORE_EVENT_SPECS) {
    assert.ok(spec.producers.length > 0 && spec.producers.every((p) => modules.has(p)), `${spec.type}：${spec.producers.join('、')}`);
    assert.ok(spec.provenance.length > 0, spec.type);
    assert.equal(spec.durable, !NOT_DURABLE.includes(spec.type), spec.type);
  }
});

// modelText By defineEvents From the verification rules, "The path is indeed."ModelText"by check:catalog Check tools/It's a good sign.modelText Fields)
test('[CR-11] 核心目录：volatile 的每条路径都走得通', () => {
  for (const spec of CORE_EVENT_SPECS) {
    for (const path of spec.volatile ?? []) assert.ok(schemasAtPath(spec.payload, path).length > 0, `${spec.type} 的 ${path}`);
  }
});
