import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgePackageBuild, packageStaleness } from '../../accept/judge/package-build.js';

const GOOD_RELEASE = { name: 'release', code: 0, output: 'x\nCHECK release PASS findings=0 allow_used=0\n' };
const GOOD_SMOKE = { ok: true, steps: [{ name: '起本机服务', ok: true, detail: '' }, { name: '退出', ok: true, detail: '' }] };

test('[1-9] 成品检查和冒烟都过：没有问题', () => {
  assert.deepEqual(judgePackageBuild(GOOD_RELEASE, GOOD_SMOKE), []);
});

test('[1-9] 成品检查有发现、退出码不是 0、没有总结行，各算一条问题', () => {
  assert.match(judgePackageBuild({ name: 'release', code: 1, output: 'CHECK release FAIL findings=2' }, GOOD_SMOKE).join('；'), /退出码 1.*FAIL findings=2/);
  assert.match(judgePackageBuild({ name: 'release', code: 0, output: 'CHECK release PASS findings=1' }, GOOD_SMOKE).join('；'), /不是“CHECK release PASS findings=0（allow_used=0）”/);
  assert.match(judgePackageBuild({ name: 'release', code: 0, output: 'CHECK release PASS findings=0 allow_used=2' }, GOOD_SMOKE).join('；'), /allow_used=2/);
  assert.match(judgePackageBuild({ name: 'release', code: 0, output: '' }, GOOD_SMOKE).join('；'), /没有总结行/);
});

test('[1-9] 冒烟没跑、某一步没过、整体与各步口径不一致，都算这一半没过', () => {
  assert.match(judgePackageBuild(GOOD_RELEASE, { ok: false, steps: [] }).join('；'), /冒烟一步都没跑/);
  assert.match(judgePackageBuild(GOOD_RELEASE, { ok: false, steps: [{ name: '页面', ok: false, detail: '回了 500' }] }).join('；'), /冒烟“页面”没过：回了 500/);
  assert.match(judgePackageBuild(GOOD_RELEASE, { ok: false, steps: [{ name: '页面', ok: true, detail: '' }] }).join('；'), /口径不一致/);
});

test('[1-9] 包要是现在这份代码干净地打的：没记 commit、打包时工作树不干净、和现在的 HEAD 不同、看不出 HEAD，都要先重新打包（Z-489）', () => {
  const head = '6186865aaaabbbbccccddddeeeeffff0000111122';
  assert.equal(packageStaleness('6186865', head), undefined);
  assert.equal(packageStaleness(head, head), undefined);
  assert.match(packageStaleness(undefined, head) ?? '', /没记打包时的 commit/);
  assert.match(packageStaleness('6186865-dirty', head) ?? '', /打包时工作树有没提交的改动（6186865-dirty）/);
  assert.match(packageStaleness('1234567', head) ?? '', /包是 1234567 打的，现在的代码是 6186865/);
  assert.match(packageStaleness('6186865', undefined) ?? '', /看不出现在的代码是哪个 commit/);
});
