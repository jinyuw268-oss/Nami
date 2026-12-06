// Number and sum of an annex (08 Section 6.8): rejected before writing, exceeded non-written events.
// The interface has been checked first; this blocks calls without interfaces and avoids direct writing task.created.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrchestratorError } from '@product/contracts';
import type { UserAttachmentInput } from '@product/protocol';
import { events, rig, USER } from './rig.js';

const MB = 1024 * 1024;

test('[08-6.8] 超过 10 个或合计超过 100 MB 就拒绝，一条事件都不写', async () => {
  const r = await rig();
  const one = await r.journal.blobs.put(Uint8Array.of(1), 'text/plain');
  const many: UserAttachmentInput[] = Array.from({ length: 11 }, () => ({ blob: one, name: 'a.txt' }));
  const taskId = r.ids.next('tsk');
  const head = r.journal.head();
  const input = {
    taskId, request: '附件太多', workspace: r.workspace, mode: { kind: 'solo' as const, agentId: r.agentId },
  };
  await assert.rejects(
    r.orch.createRootTask({ ...input, userAttachments: many }, USER),
    (error: OrchestratorError) => error.code === 'invalid' && error.message.includes('10'),
  );
  assert.equal(r.journal.head(), head);
  assert.equal((await events(r.journal, head + 1)).some((e) => e.type === 'task.created'), false);
  const huge: UserAttachmentInput = { blob: { ...one, size: 60 * MB }, name: '大.txt' };
  await assert.rejects(
    r.orch.createRootTask({ ...input, userAttachments: [huge, huge] }, USER),
    (error: OrchestratorError) => error.code === 'invalid' && error.message.includes('100'),
  );
  assert.equal(r.journal.head(), head);
});
