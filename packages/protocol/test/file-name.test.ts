// 10 SR-89: six file names for upload and drop-down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeFileName } from '../src/index.js';

const utf8 = (value: string): number => new TextEncoder().encode(value).length;

test('[SR-89] 文件名：NFC、最后一段、删控制符、换掉非法字符、去首尾点与空格、截到 200 字节', () => {
  assert.equal(sanitizeFileName('笔记.txt'), '笔记.txt');
  assert.equal(sanitizeFileName('e\u0301'), '\u00e9');
  assert.equal(sanitizeFileName('../../.zshrc'), 'zshrc');
  assert.equal(sanitizeFileName('folder/passwd'), 'passwd');
  assert.equal(sanitizeFileName('a\\b\\c.txt'), 'c.txt');
  assert.equal(sanitizeFileName('a\u0000b\u007Fc'), 'abc');
  assert.equal(sanitizeFileName('a\u202Eb\u200Bc\uFEFFd'), 'abcd');
  assert.equal(sanitizeFileName('a:b*c?"<>|.txt'), 'a_b_c_____.txt');
  assert.equal(sanitizeFileName('  ... '), '附件');
  assert.equal(sanitizeFileName('a b.txt '), 'a b.txt');
  const png = sanitizeFileName(`${'测'.repeat(100)}.png`);
  assert.ok(utf8(png) <= 200);
  assert.ok(png.endsWith('.png'));
  assert.equal(utf8('测'.repeat(100)), 300);
  const plain = sanitizeFileName('测'.repeat(100));
  assert.equal(utf8(plain) % 3, 0);
  assert.ok(utf8(plain) <= 200);
  const wideExt = sanitizeFileName(`${'测'.repeat(70)}.${'b'.repeat(17)}`);
  assert.ok(utf8(wideExt) <= 200);
  assert.equal(wideExt.endsWith('b'.repeat(17)), false);
  assert.equal(sanitizeFileName(`a.${'b'.repeat(16)}`).endsWith('b'.repeat(16)), true);
});
