// WAL The blogger adds: walTryBeginRead You try it again about 100 times.locking protocol.
// busy_timeout It's not gonna work. Here.shm Lock it up and force it to go wrong: open it up before it's done, then try it again.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { makeContractEnv } from '@product/testkit';
import { FactsFile } from '../src/sqlite/facts.js';

const LOCK_SHM = 'use Fcntl qw(:flock); open my $f, "+>>", $ARGV[0] or die $!; flock($f, LOCK_EX) or die $!; print "locked\\n"; STDOUT->autoflush(1); sleep 13;';

function lockShm(shm: string): Promise<ChildProcess> {
  const child = spawn('perl', ['-e', LOCK_SHM, shm], { stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    let buf = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      if (!buf.includes('locked')) return;
      resolve(child);
    });
    child.on('error', reject);
    child.on('close', () => reject(new Error(`perl 没锁住 ${shm}：${buf}`)));
  });
}

test('[1-restart] shm 上的锁让 WAL 重试耗尽时，再打开一次仍能读，不抛 locking protocol', async () => {
  const file = path.join(makeContractEnv('direct').tempDir('lock-protocol'), 'journal-000001.db');
  FactsFile.create(file, { firstSeq: 1 }).close();
  const lock = await lockShm(`${file}-shm`);
  try {
    const reader = FactsFile.openReadOnly(file);
    try {
      assert.deepEqual(reader.tail(), { seq: 0, hash: undefined });
    } finally {
      reader.close();
    }
    assert.equal(fs.existsSync(file), true);
  } finally {
    lock.kill('SIGKILL');
  }
});
