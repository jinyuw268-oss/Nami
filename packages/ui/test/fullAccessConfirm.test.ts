import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FullAccessConfirm, confirmKeyAction, isBackdropClick } from '../src/app/FullAccessConfirm.js';

// Section 8.3: Cut to "Full Unlock" pre-products' own confirmation box, confirm in the window, without a system dialogue box, no waiting pattern.
// Cancel is default; point cancels, press Esc, without a single order; {d}n},{k♪ Take it from the moment the world is in; don't go in that line without a time-bound mission. ♪

const noop = (): void => undefined;
const render = (queued: number, schedules: number): string =>
  renderToStaticMarkup(createElement(FullAccessConfirm, { queued, schedules, onConfirm: noop, onCancel: noop }));

test('[E-01] 确认框的结构：标题、说明、仍然有效、两个按钮，测试选择器是约定的名字', () => {
  const html = render(2, 0);
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /开启完全放开？/);
  assert.match(html, /它们的命令不在沙箱里运行，能读写你这个系统账户能读写的所有地方，联网不经过滤/);
  assert.match(html, /付款交给你本人完成；抹盘、删系统目录直接拒绝；操作没授权的桌面软件仍先问你/);
  assert.match(html, /data-test="policy\.full_access\.confirm"[^>]*>开启完全放开</);
  assert.match(html, /data-test="policy\.full_access\.cancel"[^>]*>取消</);
  assert.doesNotMatch(html, /同时批准/);
});

test('[E-01] 取消是默认：初始焦点在“取消”上，不在“开启”上', () => {
  const html = render(0, 0);
  const cancel = html.match(/<button[^>]*data-test="policy\.full_access\.cancel"[^>]*>/)?.[0] ?? '';
  const confirm = html.match(/<button[^>]*data-test="policy\.full_access\.confirm"[^>]*>/)?.[0] ?? '';
  assert.match(cancel, /autofocus/i);
  assert.doesNotMatch(confirm, /autofocus/i);
});

test('[E-01] 排队的请求数 n 一直写；定时任务 k 为 0 时不出那一行，大于 0 才出', () => {
  assert.match(render(3, 0), /有 3 条请求在排队，开启后仍要你逐条处理。/);
  assert.match(render(0, 0), /有 0 条请求在排队/);
  assert.doesNotMatch(render(1, 0), /定时任务/);
  assert.match(render(1, 2), /有 2 个定时任务开着，开启期间它们也按完全放开运行。/);
});

test('[E-01] 排队数和定时数必须是非负整数，否则是程序缺陷，抛出', () => {
  assert.throws(() => render(-1, 0), /排队/);
  assert.throws(() => render(1.5, 0), /排队/);
  assert.throws(() => render(0, -2), /定时/);
});

test('[E-01] Esc 取消；别的键不动；点框外（背景本身）取消，点框里不取消', () => {
  assert.equal(confirmKeyAction('Escape'), 'cancel');
  assert.equal(confirmKeyAction('Enter'), undefined);
  assert.equal(confirmKeyAction('a'), undefined);
  const backdrop = {};
  const inside = {};
  assert.equal(isBackdropClick(backdrop, backdrop), true);
  assert.equal(isBackdropClick(inside, backdrop), false);
});
