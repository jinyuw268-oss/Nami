// The job cycle gives the outside content of the list short names to the model for call; it's not omitted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ContextIncludes } from '@product/protocol';
import { MemoryBlobs } from '@product/testkit';
import { History } from '../src/agent/history.js';
import { attachmentSourceNames, contextManifest } from '../src/agent/loop-model.js';
import { JOB } from './agent-rig.js';

const includes: ContextIncludes = { instructions: [], messages: [], reports: [], notices: [] };

test('[Z-540] 按清单顺序去重，最多 5 条；附件用文件名，空名退回 ref；没有外来内容就省略', async () => {
  const names = attachmentSourceNames([
    { ref: 'att:1', name: ' 报错截图.png ' },
    { ref: 'att:1', name: '另一张.png' },
    { ref: 'att:2', name: 'notes.txt' },
    { ref: 'att:3', name: '   ' },
  ]);
  assert.deepEqual([...names.entries()], [['att:1', '报错截图.png'], ['att:2', 'notes.txt']]);
  const blobs = new MemoryBlobs();
  const listed = await contextManifest(
    { job: JOB, blobs, history: new History() },
    [['rules', { a: 1 }], ['task', { b: 2 }], ['instructions', { c: 3 }]],
    [], includes, () => undefined, 'rules-1', 1,
    {
      externalTask: [
        { kind: 'attachment', ref: 'att:1' },
        { kind: 'attachment', ref: 'att:1' },
        { kind: 'attachment', ref: 'att:2' },
        { kind: 'attachment', ref: 'att:3' },
        { kind: 'attachment', ref: 'att:4' },
        { kind: 'attachment', ref: 'att:5' },
        { kind: 'attachment', ref: 'att:6' },
      ],
      externalInstructions: [{ kind: 'attachment', ref: 'att:9' }],
    },
    names,
  );
  assert.deepEqual(listed.sources, [
    { kind: 'attachment', label: '报错截图.png' },
    { kind: 'attachment', label: 'notes.txt' },
    { kind: 'attachment', label: 'att:3' },
    { kind: 'attachment', label: 'att:4' },
    { kind: 'attachment', label: 'att:5' },
  ]);
  assert.equal(typeof listed.ref.hash, 'string');
  const bare = await contextManifest(
    { job: JOB, blobs, history: new History() },
    [['rules', { a: 1 }]], [], includes, () => undefined, 'rules-1', 1,
  );
  assert.equal('sources' in bare, false);
});
