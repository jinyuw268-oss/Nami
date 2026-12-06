// P2-19 /sandbox Positions img.convert Go one-time command (Labour command)06b Section 4.9 shape), other instructions still unsupported.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ensureRealHelper } from '@product/testkit';
import { HelperUnsupportedError, sandboxSlotImpl } from '../src/plugin/sandbox-slot.js';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const helperPath = ensureRealHelper();

test('img.convert via one-shot helper returns path/size/sha256/width/height', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'img-slot-'));
  try {
    const inPath = join(dir, 'in.png');
    const outPath = join(dir, 'out.jpg');
    writeFileSync(inPath, PNG_1X1);
    const slot = sandboxSlotImpl(
      { probe: async () => { throw new Error('unused'); }, launch: async () => { throw new Error('unused'); } },
      { helperPath },
    );
    assert.equal(slot.state, 'down');
    const result = await slot.call('img.convert', {
      inPath, outPath, format: 'jpeg', quality: 85,
    });
    assert.equal(result.path, outPath);
    assert.ok(result.size > 0);
    assert.equal(result.sha256.length, 64);
    assert.equal(result.width, 1);
    assert.equal(result.height, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('other helper commands stay unsupported', async () => {
  const slot = sandboxSlotImpl(
    { probe: async () => { throw new Error('unused'); }, launch: async () => { throw new Error('unused'); } },
    { helperPath },
  );
  await assert.rejects(() => slot.call('sys.ping', {}), (err: unknown) => err instanceof HelperUnsupportedError);
});
