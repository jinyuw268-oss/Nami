import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelMessage } from '@product/contracts';
import type { BlobRef, ToolCallId } from '@product/protocol';
import { retainRecentToolImages } from '../src/agent/tool-images.js';

const id = (n: number): ToolCallId => `tcl_${n.toString(16).padStart(24, '0')}` as ToolCallId;
const blob = (n: number): BlobRef => ({ hash: n.toString(16).padStart(64, 'a'), size: n, mime: 'image/png' });
const shot = (n: number, name: string, path?: string): ModelMessage[] => {
  const toolCallId = id(n);
  return [
    { role: 'assistant', content: [{ type: 'tool_call', toolCallId, providerCallId: `c${n}`, name, args: path === undefined ? {} : { path } }] },
    { role: 'tool', content: [{ type: 'tool_result', toolCallId, providerCallId: `c${n}`, isError: false, content: [{ type: 'image', image: blob(n) }] }] },
  ];
};
const textOf = (message: ModelMessage | undefined): string => {
  const part = message?.content[0];
  return part?.type === 'tool_result' && part.content[0]?.type === 'text' ? part.content[0].text : '';
};

test('[04-4.5] 工具图片只留最近 3 张；附件图片不占名额', () => {
  const three = [0, 1, 2].flatMap((n) => shot(n, 'fs_read', `a${n}.png`));
  assert.equal(retainRecentToolImages(three, () => ({ seq: 1 })), three);
  const four = retainRecentToolImages([0, 1, 2, 3].flatMap((n) => shot(n, 'fs_read', `p${n}.png`)), (toolCallId) => ({ seq: Number(toolCallId.slice(-2)) }));
  assert.equal(textOf(four[1]), '图片：p0.png，记录序号 0');
  assert.equal(four[7]?.content[0]?.type === 'tool_result' && four[7].content[0].content[0]?.type, 'image');
  const attached: ModelMessage = { role: 'user', label: { kind: 'attachment', ref: 'att:1' }, content: [{ type: 'image', image: blob(9) }] };
  const mixed = retainRecentToolImages([attached, ...shot(4, 'screenshot')], () => ({ seq: 12, summary: '桌面' }));
  assert.equal(mixed[0], attached);
  const shots = retainRecentToolImages([0, 1, 2, 3].flatMap((n) => shot(n, n === 0 ? 'screenshot' : 'fs_read', `p${n}.png`)), () => ({ seq: 8, summary: '桌面' }));
  assert.equal(textOf(shots[1]), '截图：桌面，记录序号 8');
});
