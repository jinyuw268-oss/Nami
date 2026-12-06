import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeInvisible } from '../src/text/escape.js';

// 10 Article 1 of Section 5.4 (Accountable SR-61: Invisible and two-way control characters display visible transpositions, e. g. ⟨U+202E⟩.

test('[E-01] 双向控制字符：转成 ⟨U+XXXX⟩，其余文字不动', () => {
  assert.equal(escapeInvisible('rm \u202Etxt.exe'), 'rm ⟨U+202E⟩txt.exe');
  assert.equal(escapeInvisible('a\u2066b\u2069c'), 'a⟨U+2066⟩b⟨U+2069⟩c');
});

test('[E-01] 零宽字符、字节序标记、控制字符、行分隔符都转', () => {
  assert.equal(escapeInvisible('a\u200Bb\u200Cc\u200Dd\uFEFFe'), 'a⟨U+200B⟩b⟨U+200C⟩c⟨U+200D⟩d⟨U+FEFF⟩e');
  assert.equal(escapeInvisible('x\u0000y\u001Bz'), 'x⟨U+0000⟩y⟨U+001B⟩z');
  assert.equal(escapeInvisible('p\u2028q\u2029r'), 'p⟨U+2028⟩q⟨U+2029⟩r');
});

test('[E-01] 普通的换行、制表、空格和中文、表情都原样', () => {
  const text = '第一行\n\t第二行 😀 mixed ABC';
  assert.equal(escapeInvisible(text), text);
});

test('[E-01] 码位在基本平面之外的格式字符也转，写成完整的码位', () => {
  assert.equal(escapeInvisible('a\u{E0041}b'), 'a⟨U+E0041⟩b');
});
