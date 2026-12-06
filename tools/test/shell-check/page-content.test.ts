// ST-1.12 外壳测试页补上的两项：看过模型文字里的外部图片、看过带脚本的 HTML 之后，缺口只剩摄像头。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageGaps } from '../../shell-check/page-content.js';

test('[ST-1.12] 外部图片和带脚本页面都看过：缺口只剩没申请摄像头', () => {
  const gaps = pageGaps({ external: true, html: true });
  assert.equal(gaps.some((gap) => gap.includes('外部图片')), false);
  assert.equal(gaps.some((gap) => gap.includes('带脚本')), false);
  assert.equal(gaps.some((gap) => gap.includes('摄像头')), true);
});

test('[ST-1.12] 带脚本页面没看全：缺口里写带脚本，不写外部图片', () => {
  const gaps = pageGaps({ external: true, html: false });
  assert.equal(gaps.some((gap) => gap.includes('外部图片')), false);
  assert.equal(gaps.some((gap) => gap.includes('带脚本')), true);
  assert.equal(gaps.some((gap) => gap.includes('摄像头')), true);
});
