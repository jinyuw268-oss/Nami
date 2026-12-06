import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePreviewOpen } from '../src/preview/openParams.js';
import { defaultLocalState } from '../src/store/local.js';
import { INTRO_SAFETY_KEY, applyPreviewOpen } from '../src/preview/openParams.js';

// 预览入口的地址参数（只在 --preview --sample 的预览包里生效，正式构建的入口不引用）：给无窗口截图用，不能点的东西靠地址直接打开。
// ?open=basis:<序号> 打开依据面板；?intro=0 收起第一次打开的安全说明。别的参数、写错的值一律忽略。

test('[E-01] open=basis:<序号>：打开依据面板，只认正整数', () => {
  assert.deepEqual(parsePreviewOpen('?open=basis:14'), { basisSeq: 14, hideIntro: false });
  assert.deepEqual(parsePreviewOpen('?port=1&open=basis:3&intro=0'), { basisSeq: 3, hideIntro: true });
  for (const bad of ['', '?', '?open=basis:', '?open=basis:0', '?open=basis:-2', '?open=basis:1.5', '?open=basis:x', '?open=other:3', '?intro=1']) {
    assert.deepEqual(parsePreviewOpen(bad), { hideIntro: false }, bad);
  }
});

test('[E-01] open=newtask：打开新任务表单', () => {
  assert.deepEqual(parsePreviewOpen('?open=newtask'), { newTask: true, hideIntro: false });
  assert.equal(applyPreviewOpen(defaultLocalState(), { newTask: true, hideIntro: false }).drafts['newtask:open'], '1');
});

test('[E-01] 套到本地状态上：基础状态不变的部分保持原样', () => {
  const base = defaultLocalState();
  assert.equal(applyPreviewOpen(base, { hideIntro: false }), base);
  const opened = applyPreviewOpen(base, { basisSeq: 14, hideIntro: true });
  assert.deepEqual(opened.basis, { kind: 'entry', seqs: [14] });
  assert.ok((opened.dismissed[INTRO_SAFETY_KEY] ?? 0) >= 1);
  assert.equal(opened.view, base.view);
});
