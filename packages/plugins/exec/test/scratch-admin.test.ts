// Section 4.2: emptied tmp, cache and attachments, and write sandbox.scratch_cleared.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Journal } from '@product/contracts';
import type { ActorRef, EventDraft } from '@product/protocol';
import { LocalScratchAdmin } from '../src/scratch-admin.js';
import { scratchLayout } from '../src/scratch.js';
import { tempDir } from './support/fixtures.js';

const ACTOR: ActorRef = { kind: 'user' };

test('[06-4.2] clear 删掉 tmp、cache、attachments，字节数是删之前的，并写清空事件', async () => {
  const root = tempDir('scratch-admin').dir;
  const agentId = 'agt_1';
  const layout = scratchLayout(root, agentId);
  await mkdir(layout.tmp, { recursive: true });
  await mkdir(join(layout.root, 'attachments', 'tsk_1'), { recursive: true });
  await writeFile(join(layout.tmp, 'note.txt'), 'hello');
  await writeFile(join(layout.root, 'attachments', 'tsk_1', 'a.txt'), 'abcd');
  const drafts: EventDraft[] = [];
  const journal: Pick<Journal, 'append'> = { append: async (batch) => { drafts.push(...(Array.isArray(batch) ? batch : [])); return []; } };
  const admin = new LocalScratchAdmin(root, journal);
  assert.deepEqual(await admin.status(agentId), { bytes: 9, files: 2 });
  assert.deepEqual(await admin.clear(agentId, ACTOR), { bytes: 9 });
  assert.deepEqual(await admin.status(agentId), { bytes: 0, files: 0 });
  assert.equal(drafts[0]?.type, 'sandbox.scratch_cleared');
  assert.deepEqual(drafts[0]?.data, { agentId, bytes: 9 });
});
