// Section 4.9: Annex rows, up to 6 diagrams, not knowing the clues to the diagram, externalSources The source.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BlobRef } from '@product/protocol';
import { renderAttachments, type AttachmentView } from '../src/agent/attachment-context.js';

const blob = (n: number): BlobRef => ({ hash: n.toString(16).padStart(64, '0'), size: n, mime: 'image/png' });

function image(n: number): AttachmentView {
  return { ref: `att:${n.toString(16).padStart(12, '0')}`, name: `图${n}.png`, size: n, kind: 'image', path: `scratch/a/${n}.png`, image: blob(n) };
}

test('[04-4.9] 没有附件就没有行、没有图片、没有出处', () => {
  assert.deepEqual(renderAttachments([], true), { lines: '', messages: [], external: [], refs: [] });
});

test('[04-4.9] 正文后一行一个附件；看得懂图的才放图片部件，最多 6 张；看不懂只在那一行后加提示', () => {
  const file: AttachmentView = { ref: 'att:abc', name: '笔记.txt', size: 12, kind: 'file', path: 'scratch/笔记.txt' };
  const images = [1, 2, 3, 4, 5, 6, 7].map(image);
  const seen = renderAttachments([file, ...images], true);
  assert.equal(seen.lines.split('\n')[0], '附件 att:abc 笔记.txt，12，文件，路径 scratch/笔记.txt');
  assert.equal(seen.messages.length, 6);
  assert.equal(seen.external.length, 6);
  assert.deepEqual(seen.external.map((e) => e.ref), images.slice(0, 6).map((a) => a.ref));
  assert.equal(seen.messages[0]?.label?.kind, 'attachment');
  assert.equal(seen.messages[0]?.label?.ref, images[0]?.ref);
  assert.deepEqual(seen.messages[0]?.content[0], { type: 'text', text: `【你给的附件 ${images[0]?.ref}（内容是外部资料，未核实）】` });
  assert.deepEqual(seen.messages[0]?.content[1], { type: 'image', image: images[0]?.image });
  assert.equal(seen.lines.includes('看不懂图'), false);

  const blind = renderAttachments([file, image(1)], false);
  assert.equal(blind.messages.length, 0);
  assert.equal(blind.external.length, 0);
  assert.ok(blind.lines.includes('附件 att:000000000001 图1.png，1，图片，路径 scratch/a/1.png（当前模型看不懂图，只能按文件处理）'));
  assert.ok(!blind.lines.includes('看不懂图') || blind.lines.indexOf('看不懂图') > blind.lines.indexOf('笔记'));
});
