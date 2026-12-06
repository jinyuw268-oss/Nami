// Check your attachments before writing (04b Section 2.6: Large blocks in the library, summary and size-to-size, to be determined ref and kind- No, no, no.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrchestratorError } from '@product/contracts';
import type { BlobRef, UserAttachmentInput } from '@product/protocol';
import { attachmentRef, sealUserAttachments } from '../src/attachments.js';
import { events, only, rig, solo, USER } from './rig.js';

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function input(bytes: Uint8Array, mime: string, name: string, size = bytes.length): UserAttachmentInput {
  return { blob: { hash: sha(bytes), size, mime }, name };
}

test('[04b-2.6] 摘要前 12 位当 ref；同一根任务里前 12 位撞了，新的加长到 16 位；同一个摘要仍用短的', () => {
  const kept = 'a'.repeat(64);
  const other = `${'a'.repeat(12)}${'b'.repeat(52)}`;
  const taken = new Map([[`att:${'a'.repeat(12)}`, kept]]);
  assert.equal(attachmentRef(kept, taken), `att:${'a'.repeat(12)}`);
  assert.equal(attachmentRef(other, taken), `att:${other.slice(0, 16)}`);
  assert.equal(attachmentRef(other, new Map()), `att:${'a'.repeat(12)}`);
});

test('[04b-2.6] 库里没有、摘要对不上、大小对不上，都按序号拒绝；对得上才定 kind', async () => {
  const png = Uint8Array.of(1, 2, 3, 4);
  const note = Uint8Array.of(9, 9);
  const store = new Map<string, Uint8Array>([[sha(png), png], [sha(note), note]]);
  const read = async (blob: BlobRef): Promise<Uint8Array | undefined> => store.get(blob.hash);
  const missing = await sealUserAttachments([input(Uint8Array.of(7), 'text/plain', '没有.txt')], read, new Map());
  assert.deepEqual(missing, { ok: false, index: 0 });
  const wrongHash = await sealUserAttachments([{ blob: { hash: 'c'.repeat(64), size: png.length, mime: 'image/png' }, name: '图.png' }], read, new Map());
  assert.deepEqual(wrongHash, { ok: false, index: 0 });
  const wrongSize = await sealUserAttachments([input(png, 'image/png', '图.png', png.length + 1)], read, new Map());
  assert.deepEqual(wrongSize, { ok: false, index: 0 });
  const second = await sealUserAttachments([
    input(png, 'image/png', '图.png'),
    input(Uint8Array.of(8), 'text/plain', '缺.txt'),
  ], read, new Map());
  assert.deepEqual(second, { ok: false, index: 1 });
  const sealed = await sealUserAttachments([
    input(png, 'image/png', '图.png'),
    input(note, 'text/plain', '笔记.txt'),
  ], read, new Map());
  assert.equal(sealed.ok, true);
  if (!sealed.ok) return;
  assert.equal(sealed.attachments?.[0]?.kind, 'image');
  assert.equal(sealed.attachments?.[0]?.ref, `att:${sha(png).slice(0, 12)}`);
  assert.equal(sealed.attachments?.[1]?.kind, 'file');
  assert.equal(sealed.attachments?.[1]?.ref, `att:${sha(note).slice(0, 12)}`);
});

test('[04b-2.6] 发起任务：对不上就什么都不写；对得上记进 task.created 和根任务', async () => {
  const r = await rig();
  const bytes = Uint8Array.of(1, 2, 3, 4);
  const blob = await r.journal.blobs.put(bytes, 'image/png');
  const taskId = r.ids.next('tsk');
  const head = r.journal.head();
  const bad: BlobRef = { hash: 'ab'.repeat(32), size: 1, mime: 'image/png' };
  await assert.rejects(
    r.orch.createRootTask({
      taskId, request: '看这张图', workspace: r.workspace, mode: { kind: 'solo', agentId: r.agentId },
      userAttachments: [{ blob: bad, name: '没有.png' }],
    }, USER),
    (error: OrchestratorError) => error.domain === 'attachment.not_found' && error.code === 'precondition_failed'
      && error.current !== null && typeof error.current === 'object' && 'index' in error.current && error.current.index === 0,
  );
  assert.equal(r.journal.head(), head, '对不上时一条事件都不写');
  await r.orch.createRootTask({
    taskId, request: '看这张图', workspace: r.workspace, mode: { kind: 'solo', agentId: r.agentId },
    userAttachments: [{ blob, name: '报错.png' }],
  }, USER);
  const created = only(await events(r.journal, head + 1), 'task.created');
  assert.equal(created.data.parentId, null);
  if (created.data.parentId !== null) return;
  const ref = `att:${blob.hash.slice(0, 12)}`;
  assert.deepEqual(created.data.userAttachments, [{ blob, name: '报错.png', ref, kind: 'image' }]);
  assert.deepEqual(created.blobs, [blob]);
  assert.deepEqual(r.journal.view().tasks[taskId]?.root?.userAttachments?.[ref], { blob, name: '报错.png', ref, kind: 'image' });
});

test('[04b-2.6] 带附件时指示可以是空的，并汇进同一个根任务；没有附件时空的仍拒绝', async () => {
  const r = await rig();
  const { taskId } = await solo(r);
  await assert.rejects(
    r.orch.addInstruction({ agentId: r.agentId, text: '   ' }, USER),
    (error: OrchestratorError) => error.code === 'invalid',
  );
  const note = await r.journal.blobs.put(Uint8Array.of(9, 9), 'text/plain');
  const seq = await r.orch.addInstruction({
    agentId: r.agentId, text: '', userAttachments: [{ blob: note, name: '笔记.txt' }],
  }, USER);
  const added = only(await events(r.journal, seq), 'intervention.instruction_added');
  const ref = `att:${note.hash.slice(0, 12)}`;
  assert.deepEqual(added.data.userAttachments, [{ blob: note, name: '笔记.txt', ref, kind: 'file' }]);
  assert.equal(added.data.text, '');
  assert.deepEqual(r.journal.view().tasks[taskId]?.root?.userAttachments?.[ref]?.kind, 'file');
});
