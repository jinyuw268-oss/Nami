import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConnectionTestReport } from '@product/protocol';
import { ModelSettingsView, interruptsTest, keyState, type ModelSettingsViewProps } from '../src/app/ModelSettingsView.js';
import { offer, summary } from './support/modelFixtures.js';

// The smallest "model" page of the settings (07 § 11.1): only preset DeepSeek;keys only not read, only "set"
// Do not detect when key is not available D The problem code is written in Chinese by comparison, "This model is not working" by unknown name, and the original is shown in the original; the test results are three written and the model returns the word "unverified".

const noop = (): void => undefined;
function view(extra: Partial<ModelSettingsViewProps>): string {
  return renderToStaticMarkup(createElement(ModelSettingsView, {
    offer: offer(true), models: [], defaultModel: null, keyValue: '', keyStatus: { busy: false }, defaultStatus: { busy: false }, testStatus: { busy: false },
    testing: false, formatTime: (at: number) => `T${at}`, onKey: noop, onSaveKey: noop, onChoose: noop, onSetDefault: noop, onTest: noop, ...extra,
  }));
}

test('[E-01] 有没有密钥看 models.list 的问题码：这家还没出现在列表里或带 no_credentials 是没设，带 key_store_locked 是锁着，否则已设置', () => {
  assert.equal(keyState([], 'deepseek'), 'missing');
  assert.equal(keyState([summary('deepseek-flash', 'F', ['no_credentials'])], 'deepseek'), 'missing');
  assert.equal(keyState([summary('deepseek-flash', 'F', ['key_store_locked'])], 'deepseek'), 'locked');
  assert.equal(keyState([summary('deepseek-flash', 'F')], 'deepseek'), 'set');
});

test('[E-01] 还没配过：密钥“还没有设置”，写明只存在这台电脑上、未使用系统钥匙串和到哪里取；模型照目录列；不能设默认，“测试连接”不让点，提示先填密钥', () => {
  const html = view({ offer: offer(false) });
  assert.match(html, /data-test="settings\.models"/);
  assert.match(html, /data-test="models\.key\.state"[^>]*>还没有设置</);
  assert.match(html, /<input type="password"[^>]*data-test="models\.key\.input"/);
  assert.match(html, /未使用系统钥匙串/);
  assert.match(html, /到哪里取密钥：https:\/\/platform\.deepseek\.com\/api_keys/);
  assert.match(html, /DeepSeek Flash · 能看图/);
  assert.match(html, /DeepSeek V4 Pro · 不能看图/);
  assert.match(html, /<button[^>]*data-test="models\.default\.set"[^>]*disabled=""/);
  assert.match(html, /<button[^>]*data-test="models\.test"[^>]*disabled=""/);
  assert.match(html, /先填密钥/);
});

test('[E-01] 配好了：密钥只显示“已设置”；现在的默认模型标出来；选了模型就能测', () => {
  const html = view({ models: [summary('deepseek-flash', 'DeepSeek Flash'), summary('deepseek-v4-pro', 'DeepSeek V4 Pro', [], false)], defaultModel: { providerId: 'deepseek', modelId: 'deepseek-flash' }, choice: 'deepseek-flash' });
  assert.match(html, /data-test="models\.key\.state"[^>]*>已设置</);
  assert.match(html, /DeepSeek Flash · 能看图（现在的默认模型）/);
  assert.match(html, /<button[^>]*data-test="models\.test"(?![^>]*disabled)[^>]*>测试连接</);
  assert.match(html, /测的是：DeepSeek Flash/);
});

test('[E-01] 模型的问题码写中文；不认识的写“这个模型暂时不能用”，原码放在“原文”下', () => {
  const html = view({ models: [summary('deepseek-flash', 'DeepSeek Flash', ['no_context_window', 'quota_frozen'])] });
  assert.match(html, /不知道这个模型一次能读多少内容（缺上下文长度）/);
  assert.match(html, /这个模型暂时不能用/);
  assert.match(html, /原文：quota_frozen/);
  assert.doesNotMatch(html, /no_context_window/);
});

test('[E-01] 等结果时本机服务断开或重新同步（被取消的测试不会写结果）：不再等，写“上次测试没做完，请再测一次”（Z-500）', () => {
  assert.equal(interruptsTest('disconnected'), true);
  assert.equal(interruptsTest('resyncing'), true);
  assert.equal(interruptsTest('live'), false);
  assert.equal(interruptsTest('catching_up'), false);
  const html = view({ models: [summary('deepseek-flash', 'DeepSeek Flash')], choice: 'deepseek-flash', unfinished: true });
  assert.match(html, /data-test="models\.test\.unfinished"[^>]*>上次测试没做完，请再测一次</);
  assert.match(html, /<button[^>]*data-test="models\.test"(?![^>]*disabled)/, '能再测');
});

test('[E-01] 断开时保存密钥、设为默认、测试连接都不能点', () => {
  const html = view({ models: [summary('deepseek-flash', 'DeepSeek Flash')], choice: 'deepseek-flash', keyValue: 'sk-test', frozen: true });
  assert.match(html, /data-test="models\.key\.save"[^>]*disabled=""/);
  assert.match(html, /data-test="models\.default\.set"[^>]*disabled=""/);
  assert.match(html, /data-test="models\.test"[^>]*disabled=""/);
});

test('[E-01] 测试连接：已受理时写明结果以记录为准、要等多久；结果到了三项照实写，模型回的话标“未核实”', () => {
  const pending = view({ models: [summary('deepseek-flash', 'DeepSeek Flash')], choice: 'deepseek-flash', testing: true });
  assert.match(pending, /data-test="models\.test\.pending"[^>]*>已受理，结果以记录为准/);
  assert.match(pending, /<button[^>]*data-test="models\.test"[^>]*disabled=""/, '等结果时不能再点');
  const report: ConnectionTestReport = {
    providerId: 'deepseek', modelId: 'deepseek-flash', configHash: 'a'.repeat(64), at: 7000, usage: {} as never, cost: null,
    results: {
      stream: { outcome: 'pass', callIds: [] },
      tools: { outcome: 'fail', callIds: [], hint: '模型没有调用工具', observed: { modelText: '我直接回答' } as never },
      images: { outcome: 'error', callIds: [], failure: 'capability_missing', message: '余额不足\u202Ex' },
    },
  };
  const done = view({ models: [summary('deepseek-flash', 'DeepSeek Flash')], choice: 'deepseek-flash', report });
  assert.match(done, /测试结果（T7000）/);
  assert.match(done, /data-item="stream"[^>]*>流式文字：通过/);
  assert.match(done, /data-item="tools"[^>]*>工具调用：没通过：模型没有调用工具/);
  assert.match(done, /模型回的话（未核实）：/);
  assert.match(done, /我直接回答/);
  assert.match(done, /data-item="images"[^>]*>看图：这个模型标着不能看图，没测/);
  assert.match(done, /原文（未核实）：余额不足⟨U\+202E⟩x/);
});
