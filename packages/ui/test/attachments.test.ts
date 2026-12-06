// Annex Article (07 Section 5.6): Unsendable upload, failed line marked, unspattled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TextBox } from '../src/app/AnswerBox.js';
import { readyAttachments, uploadsInProgress, type AttachmentRow } from '../src/app/attachments.js';

const ready: AttachmentRow = {
  id: 'upl_1', name: 'note.txt', size: 4, state: 'ready',
  input: { blob: { hash: 'ab'.repeat(32), size: 4, mime: 'text/plain' }, name: 'note.txt' },
};
const uploading: AttachmentRow = { id: 'upl_2', name: 'shot.png', size: 8, state: 'uploading' };
const failed: AttachmentRow = { id: 'upl_3', name: 'big.bin', size: 30, state: 'failed', error: '单个附件不能超过 30 MB' };

test('[07-5.6] 发出的只有传完的引用；上传中不能按发送；失败的一行带着原因', () => {
  assert.equal(uploadsInProgress([ready]), false);
  assert.equal(uploadsInProgress([uploading]), true);
  assert.deepEqual(readyAttachments([ready, failed, uploading]), [ready.input]);
  const html = renderToStaticMarkup(createElement(TextBox, {
    value: '看看', placeholder: '回答它', sendLabel: '回答', busy: false, testId: 'chat.answer',
    attachments: [failed, uploading], onChange: () => undefined, onSend: () => undefined,
  }));
  assert.match(html, /data-test="attachment\.add"/);
  assert.match(html, /data-state="failed"[^>]*data-name="big\.bin"/);
  assert.match(html, /单个附件不能超过 30 MB/);
  assert.match(html, /附件还在上传/);
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);
});
