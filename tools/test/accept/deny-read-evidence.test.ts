// ST-1.7 The evidence leaves more intercepts than the serial number and type, there are no entries that are disabled, the type of approval of facts... not here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecordedEvent } from '@product/testkit';
import { denyReadEvidence } from '../../accept/support/deny-read-evidence.js';

const OUTSIDE = 'home/someone/.ssh/id_ed25519';
const SECRET = 'ses_' + 'a'.repeat(43);
const TEST_DIR = 'out/tmp/st17-home/vault';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });

test('[ST-1.7] 证据留下 sandbox.denied 的 op 和有没有 denyReadEntry，以及审批事实的类别，不留下路径和密钥', () => {
  const rows = denyReadEvidence([
    ev(21, 'sandbox.denied', { op: 'read', denyReadEntry: TEST_DIR, target: OUTSIDE }),
    ev(22, 'tool.output_delta', { text: SECRET }),
    ev(25, 'approval.requested', {
      action: {
        facts: [
          { label: '沙箱里不能读的位置', value: TEST_DIR, recognizedBy: 'fact' },
          { label: '命令', value: `cat ${OUTSIDE} ${SECRET}`, recognizedBy: 'boundary' },
        ],
      },
    }),
    ev(37, 'sandbox.denied', { op: 'write', target: OUTSIDE }),
  ]);
  const text = JSON.stringify(rows);
  assert.equal(text.includes(OUTSIDE), false);
  assert.equal(text.includes(SECRET), false);
  assert.equal(text.includes(TEST_DIR), false);
  assert.deepEqual(rows.map((row) => row.seq), [21, 22, 25, 37]);
  const read = rows[0];
  const approval = rows[2];
  const write = rows[3];
  assert.equal(read?.op, 'read');
  assert.equal(read?.hasDenyReadEntry, true);
  assert.deepEqual(approval?.factLabels, ['沙箱里不能读的位置', '命令']);
  assert.equal(write?.op, 'write');
  assert.equal(write?.hasDenyReadEntry, false);
  assert.equal('op' in (rows[1] ?? {}), false);
});
