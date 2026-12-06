import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citedDigests, formatProblems, hasApproval, hasConsent, isNone, parseMessage } from '../../../check/lib/commit-message.js';

const GOOD = [
  'P1-03: 提交检查为什么要先写成函数',
  '',
  '为什么：说明的写法要查，',
  '拆成纯函数才好测。',
  '验证：node --test → tests 9 pass 9；报告 out/reports/verify-20261111-100000-000.json digest 0123abcd',
  '影响：P1-03',
  '测试改动：无',
  '',
  'Reviewed-by: Cursor <cursoragent@cursor.com>',
  '',
].join('\n');

function problems(text: string): string[] {
  return formatProblems(parseMessage(text)).map((p) => `${p.line}:${p.message}`);
}

test('[CR-21] 照 11 第 10.3 节写的说明没有问题；续行算进上一节，空行与 Reviewed-by 不算进“测试改动”', () => {
  assert.deepEqual(problems(GOOD), []);
  const parsed = parseMessage(GOOD);
  assert.equal(parsed.first, 'P1-03: 提交检查为什么要先写成函数');
  assert.equal(parsed.sections.get('为什么')?.text, '说明的写法要查，\n拆成纯函数才好测。');
  assert.equal(parsed.sections.get('测试改动')?.text, '无');
});

test('[CR-21] 首行：冒号全角半角都行；缺范围、冒号后没有空格、超过 72 个字符（一个汉字算一个）都报', () => {
  assert.deepEqual(problems(GOOD.replace('P1-03: ', 'P1-03：')), []);
  assert.match(problems(GOOD.replace('P1-03: ', 'P1-03 '))[0] ?? '', /^1:首行要写成/);
  assert.match(problems(GOOD.replace('P1-03: ', 'P1-03:'))[0] ?? '', /^1:首行要写成/);
  assert.match(problems(GOOD.replace('P1-03: 提交检查为什么要先写成函数', `P1-03: ${'字'.repeat(66)}`))[0] ?? '', /^1:首行有 73 个字符/);
  assert.deepEqual(problems(GOOD.replace('P1-03: 提交检查为什么要先写成函数', `P1-03: ${'字'.repeat(65)}`)), []);
});

test('[CR-21] 第二行要空；四行关键字缺一报一条；关键字后面没有内容也报', () => {
  assert.match(problems(GOOD.replace('\n\n为什么', '\n又一行\n为什么'))[0] ?? '', /^2:第二行要空着/);
  const noImpact = problems(GOOD.replace('影响：P1-03\n', ''));
  assert.equal(noImpact.length, 1);
  assert.match(noImpact[0] ?? '', /缺少“影响：”/);
  assert.match(problems(GOOD.replace('影响：P1-03', '影响：'))[0] ?? '', /“影响：”后面没有内容/);
  assert.equal(problems('P1-03: 只有一行\n').length, 4);
});

test('[CR-21] 冒号全角、半角都行；# 开头的注释行和剪刀线以下的内容不算；Windows 换行也行', () => {
  const edited = `# 这是编辑器里的注释\n${GOOD.replace(/：/g, ':').replace(/\n/g, '\r\n')}# ------------------------ >8 ------------------------\n为什么：被剪掉\n`;
  assert.deepEqual(problems(edited), []);
});

test('[CR-21] git 自己生成的 Merge、Revert 说明放行，并标成 generated', () => {
  for (const text of ['Merge branch \'p1/a\' into p1/main\n', 'Revert "P1-03: x"\n\nThis reverts commit abc.\n']) {
    const parsed = parseMessage(text);
    assert.equal(parsed.generated, true);
    assert.deepEqual(formatProblems(parsed), []);
  }
  assert.equal(parseMessage(GOOD).generated, false);
});

test('[CR-17] “无”的几种写法；已获用户同意要有日期和一句话', () => {
  for (const value of ['无', ' 无 ', '无。']) assert.equal(isNone(value), true, value);
  for (const value of ['无需', '改了断言', '']) assert.equal(isNone(value), false, value);
  assert.equal(hasConsent('大改动：拆不开；已获用户同意：2026-11-11，用户在聊天里说可以'), true);
  assert.equal(hasConsent('已获用户同意：11月11日 用户同意改检查脚本'), true);
  assert.equal(hasConsent('已获用户同意：用户同意了'), false);
  assert.equal(hasConsent('已获用户同意：2026-11-11'), false);
  assert.equal(hasConsent('没有这一句'), false);
});

test('[CR-21] 验证里写的 digest：取 8 位十六进制，不认长短不对的', () => {
  assert.deepEqual(citedDigests('npm run verify → PASS；digest 0123abcd；另一份 digest 89ABCDEF 与 digest 1234567'), ['0123abcd']);
  assert.deepEqual(citedDigests('没有'), []);
});

test('[CR-17] 改检查脚本与豁免清单的同意：用户（日期和一句话），或架构师（日期，加台账或裁决编号）；大改动的同意只认用户', () => {
  assert.equal(hasApproval('已获用户同意：2026-11-11，用户说可以'), true);
  assert.equal(hasApproval('已获架构师同意：2026-11-12，裁决 Z-216'), true);
  assert.equal(hasApproval('已获架构师同意：2026-11-12，台账 C-96'), true);
  assert.equal(hasApproval('已获架构师同意：2026-11-12，口头说可以'), false);
  assert.equal(hasApproval('已获架构师同意：Z-216'), false);
  assert.equal(hasApproval('没有这一句'), false);
  assert.equal(hasConsent('已获架构师同意：2026-11-12，裁决 Z-216'), false);
});
