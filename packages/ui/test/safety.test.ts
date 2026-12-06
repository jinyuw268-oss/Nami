import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from '../src/app/App.js';
import { SafetyPage, firstSentence } from '../src/app/SafetyPage.js';
import { SAFETY_INTRO_BASIS, SAFETY_INTRO_KEY, dismissSafetyIntro, type SafetyItem } from '../src/safety/items.js';
import { SAFETY_ITEMS } from '../src/safety/items.js';
import { PERSIST_KEYS } from '../src/store/persist.js';
import { StoreProvider } from '../src/store/react.js';
import { helloFrame, memoryStorage, started } from './support/storeHarness.js';

// 07 Section 11.1 "Security statement",10 Section 9.3: Stage 1: Show Article 12, each default fold, only the title and the first sentence "What does it mean" and click on the full text of the four columns
// The first time you opened the interface, it appeared. Put it in the memory.dismissed It's...intro:safety (value 1) and then stay on the settings page. No internal numbers shown; no enforcement.
// This chapter is only available in a layout: the contents of the entry are from section 9.3, which safety/items.ts One.

const sample: readonly SafetyItem[] = [
  { id: 'RR-90', title: '第一件事', means: '示例：<b>不是标签</b>。这是第二句。', mitigation: '先问', shown: '安全说明', advice: '少用“以后都”' },
  { id: 'RR-91', title: '第二件事', means: '第二条', mitigation: '沙箱，见 `~/.ssh`', shown: '审批卡片', advice: '无' },
];

test('[E-01] 安全说明页：编号列表，每条一个折叠块（默认不展开），标题和第一句在摘要里，四栏全文在里面，按给定顺序，一律纯文本', () => {
  const html = renderToStaticMarkup(createElement(SafetyPage, { items: sample }));
  assert.match(html, /data-test="page\.safety"/);
  assert.match(html, /安全说明/);
  assert.match(html, /<ol class="c-safety__list">/);
  assert.equal((html.match(/<details/g) ?? []).length, 2);
  assert.doesNotMatch(html, /<details[^>]* open/, '默认折叠');
  assert.ok(html.indexOf('第一件事') < html.indexOf('第二件事'));
  assert.doesNotMatch(html, /RR-9\d/, '内部编号不给用户看');
  for (const label of ['意味着什么', '本产品做了什么来缩小', '界面怎么告诉你', '你可以选的加固']) assert.match(html, new RegExp(label));
  assert.match(html, /少用“以后都”/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;b&gt;不是标签&lt;\/b&gt;/);
});

test('[E-01] 摘要里只有标题和“意味着什么”的第一句；反引号包的片段排成等宽字，反引号本身不显示', () => {
  const html = renderToStaticMarkup(createElement(SafetyPage, { items: sample }));
  const summary = /<summary[^>]*>(.*?)<\/summary>/.exec(html)?.[1] ?? '';
  assert.match(summary, /第一件事/);
  assert.match(summary, /示例：&lt;b&gt;不是标签&lt;\/b&gt;。/);
  assert.doesNotMatch(summary, /这是第二句/);
  assert.doesNotMatch(summary, /先问|审批卡片/);
  assert.match(html, /沙箱，见 <code>~\/\.ssh<\/code>/);
  assert.doesNotMatch(html, /`/);
  assert.equal(firstSentence('没有句号'), '没有句号');
  assert.equal(firstSentence('一。二。'), '一。');
});

test('[E-01] 阶段 1 的 12 条：顺序和对照编号照 10 第 9.3 节，标题和四栏都不空，给用户看的字里没有内部编号和加固代号', () => {
  assert.deepEqual(SAFETY_ITEMS.map((item) => item.id), ['RR-01', 'RR-02', 'RR-03', 'RR-04', 'RR-05', 'RR-07', 'RR-11', 'RR-12', 'RR-13', 'RR-17', 'RR-19', 'RR-20']);
  assert.equal(new Set(SAFETY_ITEMS.map((item) => item.title)).size, 12);
  for (const item of SAFETY_ITEMS) {
    for (const field of [item.title, item.means, item.mitigation, item.shown, item.advice]) {
      assert.notEqual(field.trim(), '');
      assert.doesNotMatch(field, /\b(?:RR|SR|CR|Z|D|C|E|S|V|ST|P)-\d+/, `给用户看的字里有内部编号：${field}`);
      assert.doesNotMatch(field, /\bH[1-4]\b/, `给用户看的字里有加固代号：${field}`);
    }
  }
});

test('[E-01] 阶段 1 没有的功能不出现在页面上：手机、第三方插件、MCP 服务器之外的条目没混进来；标题抽查', () => {
  const titles = SAFETY_ITEMS.map((item) => item.title);
  assert.equal(titles[0], '文件里的话可能骗动 Agent');
  assert.equal(titles[3], '命令删改工作文件夹里的文件，拦不住');
  assert.equal(titles[11], '本产品依赖的软件要跟着更新');
  for (const gone of ['手机连接', '“完全放开”', '第三方插件以你的权限', '授权给 Agent 的软件', 'Agent 浏览器', 'Agent 之间']) assert.ok(!titles.some((title) => title.includes(gone)), gone);
});

test('[E-01] 措辞跟 10 第 9.3 节的新文字（先说对你意味着什么，技术名词进括号；第 17 条只写这个版本有的，Z-414）：抽查改写过的几句', () => {
  const item = (id: string): SafetyItem => SAFETY_ITEMS.find((entry) => entry.id === id) ?? assert.fail(id);
  assert.match(item('RR-02').means, /^Agent 读到的文件、命令打印出来的内容，都会发给你配置的模型服务。/);
  assert.match(item('RR-02').advice, /^把存放凭据的文件夹（比如 `~\/\.ssh`、`~\/\.aws`）加进/);
  assert.match(item('RR-05').mitigation, /^有些设置会被你常用的工具自动执行/);
  assert.equal(item('RR-05').advice, '自己运行之前，先看一眼它改了什么。');
  assert.match(item('RR-07').means, /沙箱本身还有几处没管住/);
  assert.match(item('RR-07').mitigation, /去打断或关掉别的程序/);
  assert.match(item('RR-11').means, /^你的电脑上如果有恶意程序，它的权限和你一样/);
  assert.equal(item('RR-12').advice, '本产品的数据文件夹不要放在会同步到网盘的地方。');
  assert.equal(item('RR-13').shown, '这一页；核对不通过时的警告。');
  assert.match(item('RR-17').mitigation, /现在只能用预置的 DeepSeek，它的地址是加密的（`https:\/\/` 开头）。$/);
  assert.doesNotMatch(item('RR-17').mitigation, /只在加密连接上/);
  assert.match(item('RR-19').means, /^Agent 运行的命令默认连不上这台电脑上别的程序开着的服务（本机端口）。/);
  assert.match(item('RR-20').means, /做窗口用的 Electron、跑后台服务用的 Node/);
});

const app = (store: Awaited<ReturnType<typeof started>>['store']): string =>
  renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));

async function ready(storage = memoryStorage()) {
  const h = await started({ storage });
  h.stream.emit(helloFrame(1_000_000));
  h.stream.setState({ kind: 'live' });
  h.env.runFrame();
  return h;
}

test('[E-01] 第一次打开：主区上方出现安全说明和“知道了”', async () => {
  const h = await ready();
  const html = app(h.store);
  assert.match(html, /data-test="safety-intro"/);
  assert.match(html, /data-test="page\.safety"/);
  assert.match(html, /data-test="safety-intro\.dismiss"/);
  assert.match(html, />知道了</);
});

test('[E-01] 点“知道了”：本地状态记下 intro:safety = 1，重新画就没有了，刷新（读存储）后也不再出现', async () => {
  const storage = memoryStorage();
  const h = await ready(storage);
  dismissSafetyIntro(h.store);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.dismissed[SAFETY_INTRO_KEY], SAFETY_INTRO_BASIS);
  assert.equal(SAFETY_INTRO_KEY, 'intro:safety');
  assert.equal(SAFETY_INTRO_BASIS, 1);
  assert.doesNotMatch(app(h.store), /safety-intro/);
  assert.match(storage.data.get(PERSIST_KEYS.dismissed) ?? '', /intro:safety/);
});
