import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUNDLED_CATALOG } from '../src/catalog-data.js';
import { configFromCatalog, loadBundledCatalog, parseCatalog } from '../src/catalog.js';
import { validateConfig } from '../src/config.js';

const entry = {
  id: 'acme', displayName: 'Acme', kind: 'cloud', brand: 'acme', defaultAvatar: 'builtin.other', keyHelpUrl: 'https://acme.example/keys',
  endpoints: [
    { wireFormat: 'openai_chat', baseUrl: 'https://api.acme.example/v1' },
    { wireFormat: 'anthropic_messages', baseUrl: 'https://api.acme.example/anthropic', recommended: true, compat: { anthropicVersion: '2023-06-01' } },
  ],
  auth: 'api_key', discovery: true,
  models: [{ modelId: 'acme-1', displayName: 'Acme 1', caps: { contextWindow: 128000, input: { images: true } } }],
  docs: { api: 'https://acme.example/docs' }, notes: [], verified: 'unverified',
};

test('03 8.1、8.6：随产品附带的目录合格式；新加条目要过同一套核对', () => {
  const bundled = loadBundledCatalog();
  assert.ok(bundled.catalogVersion.length > 0);
  const ok = parseCatalog(JSON.stringify({ catalogVersion: '1', checkedAt: '2026-11-12', providers: [entry] }));
  assert.ok(ok.ok, ok.ok ? '' : ok.problems.join('；'));
  assert.deepEqual(ok.value.providers[0]?.endpoints[1]?.compat, { anthropicVersion: '2023-06-01' });
});

test('Z-411：目录编进代码且与 catalog/providers.json 一致；加载时不按路径读文件（打成单文件后没有 catalog/ 目录）', () => {
  const file = fileURLToPath(new URL('../../catalog/providers.json', import.meta.url));
  assert.deepEqual(parseCatalog(JSON.stringify(BUNDLED_CATALOG)), parseCatalog(fs.readFileSync(file, 'utf8')), '改了 providers.json 要跑 npm run catalog:embed -w @product/models');
  const compiled = fs.readFileSync(fileURLToPath(new URL('../src/catalog.js', import.meta.url)), 'utf8');
  assert.equal(/node:fs|providers\.json['"]/.test(compiled), false, 'catalog.js 不该按路径读目录文件');
});

test('P1-22、03 第 4.7、8.6 节：随产品附带 DeepSeek 两个端点；看图只有 flash，输出上限字段是 max_tokens，条目写明未实测', () => {
  const catalog = loadBundledCatalog();
  const deepseek = catalog.providers.find((p) => p.id === 'deepseek');
  assert.ok(deepseek !== undefined, '目录里没有 deepseek');
  assert.deepEqual(deepseek.endpoints.map((e) => [e.wireFormat, e.baseUrl, e.recommended ?? false]), [
    ['anthropic_messages', 'https://api.deepseek.com/anthropic', true], ['openai_chat', 'https://api.deepseek.com', false],
  ]);
  const chat = deepseek.endpoints.find((e) => e.wireFormat === 'openai_chat');
  assert.equal(chat?.compat?.maxTokensField, 'max_tokens');
  assert.equal(chat?.compat?.reasoningField, 'reasoning_content');
  const images = Object.fromEntries(deepseek.models.map((m) => [m.modelId, m.caps.input?.images]));
  assert.deepEqual(images, { 'deepseek-flash': true, 'deepseek-v4-pro': false });
  assert.ok(deepseek.notes.some((n) => n.includes('没有实测')), '条目要写明能力是文档说法、未实测');
  for (const wireFormat of ['anthropic_messages', 'openai_chat'] as const) {
    const cfg = configFromCatalog(catalog, deepseek, { wireFormat });
    assert.deepEqual(validateConfig(cfg, { allowScripted: false }), [], wireFormat);
    assert.deepEqual(cfg.auth, { scheme: 'api_key', secretSlot: 'provider:deepseek' });
  }
});

test('Z-419：DeepSeek 的参考价照官方定价页（研究笔记 8.3）的高峰价、空闲半价；核实依据是查文档', () => {
  const deepseek = loadBundledCatalog().providers.find((p) => p.id === 'deepseek');
  assert.ok(deepseek !== undefined);
  assert.deepEqual(deepseek.verified !== 'unverified' && (deepseek.verified as { basis?: unknown }).basis, 'docs');
  const prices = (deepseek.priceHints ?? []).map((p) => ['modelId' in p.model ? p.model.modelId : '', p.currency, p.perMTok]);
  assert.deepEqual(prices, [
    ['deepseek-flash', 'USD', { input: 300_000, output: 1_200_000, cacheRead: 6_000 }],
    ['deepseek-v4-pro', 'USD', { input: 1_320_000, output: 3_960_000, cacheRead: 44_000 }],
    ['deepseek-flash', 'CNY', { input: 2_000_000, output: 8_000_000, cacheRead: 40_000 }],
    ['deepseek-v4-pro', 'CNY', { input: 9_000_000, output: 27_000_000, cacheRead: 300_000 }],
  ]);
  for (const p of deepseek.priceHints ?? []) {
    assert.deepEqual(p.timeOfDay, {
      utcOffset: '+08:00', basePermille: 500,
      windows: [{ weekdays: [1, 2, 3, 4, 5], from: '09:00', to: '12:00', permille: 1000 }, { weekdays: [1, 2, 3, 4, 5], from: '14:00', to: '18:00', permille: 1000 }],
    });
    assert.equal(p.source.version, '2026-11-11');
    assert.match(p.source.note ?? '', /8\.3/);
  }
});

test('Z-420：参考价的时段照 protocol 的写法，星期是 1 至 7（7 是周日），0 不认', () => {
  const hint = (weekdays: number[]): unknown => ({
    model: { catalogProvider: 'acme', modelId: 'm' }, currency: 'USD', perMTok: { input: 1, output: 2 },
    timeOfDay: { utcOffset: '+08:00', basePermille: 500, windows: [{ weekdays, from: '09:00', to: '12:00', permille: 1000 }] },
    source: { kind: 'catalog', sourceId: 'acme-pricing', version: '2026-11-12' },
  });
  const parse = (weekdays: number[]): boolean => parseCatalog(JSON.stringify({ catalogVersion: '1', checkedAt: 'x', providers: [{ ...entry, priceHints: [hint(weekdays)] }] })).ok;
  assert.equal(parse([6, 7]), true);
  assert.equal(parse([0, 1]), false);
});

test('Z-419：核实过的条目要写依据，只认 docs、tested', () => {
  const at = { at: '2026-11-12', refs: ['https://acme.example/docs'] };
  const parse = (verified: unknown): boolean => parseCatalog(JSON.stringify({ catalogVersion: '1', checkedAt: 'x', providers: [{ ...entry, verified }] })).ok;
  assert.equal(parse({ ...at, basis: 'docs' }), true);
  assert.equal(parse({ ...at, basis: 'tested' }), true);
  assert.equal(parse(at), false);
  assert.equal(parse({ ...at, basis: 'guess' }), false);
});

test('目录里地址不是 http(s)、兼容开关写错、能力写错、条目重复，都报出来', () => {
  const bad = [
    { ...entry, endpoints: [{ wireFormat: 'openai_chat', baseUrl: 'file:///etc' }] },
    { ...entry, id: 'beta', endpoints: [{ wireFormat: 'openai_chat', baseUrl: 'https://b.example', compat: { authHeader: 'basic' } }] },
    { ...entry, id: 'gamma', models: [{ modelId: 'g', displayName: 'g', caps: { contextWindow: 'big' } }] },
  ];
  for (const p of bad) assert.equal(parseCatalog(JSON.stringify({ catalogVersion: '1', checkedAt: 'x', providers: [p] })).ok, false, p.id);
  const dup = parseCatalog(JSON.stringify({ catalogVersion: '1', checkedAt: 'x', providers: [entry, entry] }));
  assert.deepEqual(dup.ok ? [] : dup.problems, ['服务商 acme 重复']);
});

test('03 8.3：从目录条目抄出的配置取推荐接口、能力进 caps.catalog、密钥位按服务商，且能通过保存校验', () => {
  const parsed = parseCatalog(JSON.stringify({ catalogVersion: '7', checkedAt: 'x', providers: [entry] }));
  assert.ok(parsed.ok);
  const provider = parsed.value.providers[0];
  assert.ok(provider !== undefined);
  const cfg = configFromCatalog(parsed.value, provider);
  assert.deepEqual([cfg.wireFormat, cfg.baseUrl, cfg.auth, cfg.origin], [
    'anthropic_messages', 'https://api.acme.example/anthropic', { scheme: 'api_key', secretSlot: 'provider:acme' }, { catalog: 'acme', catalogVersion: '7' },
  ]);
  assert.equal(cfg.models[0]?.caps.catalog?.contextWindow, 128000);
  assert.deepEqual(validateConfig(cfg, { allowScripted: false }), []);
  assert.equal(configFromCatalog(parsed.value, provider, { wireFormat: 'openai_chat' }).baseUrl, 'https://api.acme.example/v1');
});
