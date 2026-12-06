import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ModelText } from '@product/protocol';
import { ModelTextView, PREVIEW_CHARS, type ModelTextViewProps } from '../src/text/ModelTextView.js';

// Section 9.2: Text written by the model is always plain text, line dots are underlined, the whole strip and "not verified" are not written by the model; 300 words are pre-default;
// The source is judged only by type (ModelText Object), don't guess what.

const render = (props: ModelTextViewProps): string => renderToStaticMarkup(createElement(ModelTextView, props));
const text = (modelText: string, extra: { truncated?: boolean } = {}): ModelText => ({ modelText, ...extra });

test('[E-01] 行内：点状下划线的标记，悬停提示“模型写的，未核实”，不带整段的框', () => {
  const html = render({ text: text('写报告'), variant: 'inline' });
  assert.match(html, /data-test="model-text\.inline"/);
  assert.match(html, /title="模型写的，未核实"/);
  assert.match(html, />写报告</);
  assert.doesNotMatch(html, /model-text\.block/);
});

test('[E-01] 整段：框上标“模型写的 · 未核实”，正文在框里', () => {
  const html = render({ text: text('先读文件，再改。'), variant: 'block' });
  assert.match(html, /data-test="model-text\.block"/);
  assert.match(html, /模型写的 · 未核实/);
  assert.match(html, /先读文件，再改。/);
  assert.doesNotMatch(html, /model-text\.toggle/);
});

test('[E-01] 一律纯文本：标签、链接、Markdown 都当文字显示，不渲染', () => {
  const raw = '<script>alert(1)</script> [点我](https://example.com) **粗** <img src=x>';
  const html = render({ text: text(raw), variant: 'block' });
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /<a /);
  assert.doesNotMatch(html, /<strong/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /\[点我\]\(https:\/\/example\.com\)/);
});

test('[E-01] 整段超过 300 字：默认只显示前 300 个字，后面写省略号，给“展开”', () => {
  const long = '甲'.repeat(PREVIEW_CHARS) + '乙乙乙';
  const html = render({ text: text(long), variant: 'block' });
  assert.match(html, new RegExp(`甲{${PREVIEW_CHARS}}…`));
  assert.doesNotMatch(html, /乙/);
  assert.match(html, /data-test="model-text\.toggle"/);
  assert.match(html, />展开</);
});

test('[E-01] 恰好 300 字：不截、没有展开按钮；按字符数而不是 UTF-16 单元数（带表情的不被劈开）', () => {
  assert.doesNotMatch(render({ text: text('甲'.repeat(PREVIEW_CHARS)), variant: 'block' }), /model-text\.toggle/);
  const emoji = '😀'.repeat(PREVIEW_CHARS + 1);
  const html = render({ text: text(emoji), variant: 'block' });
  assert.match(html, new RegExp(`(?:😀){${PREVIEW_CHARS}}…`));
  assert.doesNotMatch(html, /\uFFFD/);
});

test('[E-01] 展开：显示全文，按钮变“收起”', () => {
  const long = '甲'.repeat(PREVIEW_CHARS) + '乙乙乙';
  const html = render({ text: text(long), variant: 'block', expanded: true });
  assert.match(html, /甲+乙乙乙/);
  assert.doesNotMatch(html, /…/);
  assert.match(html, />收起</);
});

test('[E-01] 被截断的（超过 16 KB）：展开时全文要另取；取到之前显示已有部分和“正在取全文…”，取到后显示全文', () => {
  const partial = text('开头'.repeat(PREVIEW_CHARS), { truncated: true });
  const waiting = render({ text: partial, variant: 'block', expanded: true });
  assert.match(waiting, /正在取全文…/);
  const loaded = render({ text: partial, variant: 'block', expanded: true, fullText: '完整的内容 XYZ' });
  assert.match(loaded, /完整的内容 XYZ/);
  assert.doesNotMatch(loaded, /正在取全文/);
});

test('[E-01] 被截断但字数不多：也给“展开”（全文在别处），收起时写明“内容很长，已截断”', () => {
  const html = render({ text: text('很短', { truncated: true }), variant: 'block' });
  assert.match(html, /data-test="model-text\.toggle"/);
  assert.match(html, /内容很长，已截断/);
});

test('[E-01] 行内的文字很长也不加展开：行内只用于名字、标题这类短文字', () => {
  assert.doesNotMatch(render({ text: text('长'.repeat(500)), variant: 'inline' }), /model-text\.toggle/);
});
