import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ConnectionState } from '@product/client';
import type { ComponentEntry, StreamFrame } from '@product/protocol';
import { collapseBanners, connectionLabel, selectBanners, type Banner } from '../src/store/select/banners.js';

// 07 4 Section Band Layer, 8.5 Section Protected Parts, 12.1 Section Connect Status. Bandars are only issued by hello (a) the component report and the connecting state are calculated, without reading the state of the world;
// Playback, completely untie, assembly drift, review, budget alert, etc.WorldState, etc.B The rules of the line extrapolation are combined and added.

type Hello = Extract<StreamFrame, { kind: 'hello' }>;

const entry = (slot: ComponentEntry['slot'], plugin: string, builtin: boolean, isProtected = true): ComponentEntry =>
  ({ slot, plugin: plugin as ComponentEntry['plugin'], version: '1.2.0', trust: builtin ? 'builtin' : 'trusted', builtin, protected: isProtected, state: 'active' });

function hello(overrides: Partial<Hello> = {}, components: ComponentEntry[] = []): Hello {
  return {
    kind: 'hello', protocol: 1, serverTime: 1, headSeq: 0, projectionVersion: 'v', transport: 'loopback', session: { scope: 'desktop' },
    components: { components, assembly: { source: 'data_dir', revision: 1, drift: false } }, clock: { kind: 'live' }, warnings: [], ...overrides,
  };
}

const live: ConnectionState = { kind: 'live' };
const fmt = (at: number): string => `T${at}`;
const texts = (banners: Banner[]): string[] => banners.map((banner) => banner.text);

test('[E-01] 全是产品自带的、已连接：没有横幅', () => {
  const h = hello({}, [entry('journal', 'builtin.journal', true), entry('models', 'builtin.models', true, false)]);
  assert.deepEqual(selectBanners({ connection: live, hello: h }, fmt), []);
});

test('[E-01] 受保护的位置不是产品自带的：红色、不能关，写位置名、插件名、版本和后果', () => {
  const h = hello({}, [entry('journal', 'test.fakejournal', false)]);
  const [banner, ...rest] = selectBanners({ connection: live, hello: h }, fmt);
  assert.equal(rest.length, 0);
  assert.equal(banner?.tone, 'red');
  assert.equal(banner?.closable, false);
  assert.equal(banner?.text, '当前的执行记录不是产品自带的（test.fakejournal 1.2.0）：画面是否对应真实执行，不再由本产品保证');
});

test('[E-01] 五个受保护位置各有自己的后果文字', () => {
  const slots = ['journal', 'policy', 'sandbox', 'gateway', 'secrets'] as const;
  const h = hello({}, slots.map((slot) => entry(slot, `test.${slot}`, false)));
  const got = texts(selectBanners({ connection: live, hello: h }, fmt));
  assert.equal(got.length, 5);
  assert.ok(got[1]?.startsWith('当前的审批与权限不是产品自带的（test.policy 1.2.0）：哪些操作先问你、能不能拦下，不再由本产品保证'));
  assert.ok(got[2]?.endsWith('越界能否被系统拦下，不再由本产品保证'));
  assert.ok(got[3]?.endsWith('谁能看、谁能下命令，不再由本产品保证，手机上的标识由这个部件转达'));
  assert.ok(got[4]?.endsWith('你的模型密钥由这个插件保管'));
});

test('[E-01] 不受保护的位置被换掉不挂横幅', () => {
  const h = hello({}, [entry('models', 'test.models', false, false)]);
  assert.deepEqual(selectBanners({ connection: live, hello: h }, fmt), []);
});

test('[E-01] 还没收到 hello 又不是第一次连接中：红色“组件情况未知”；连接中不显示，免得第一次连上时闪一下', () => {
  const unknown = selectBanners({ connection: { kind: 'catching_up', from: 0 }, hello: null }, fmt);
  assert.deepEqual(unknown.map((b) => [b.tone, b.text]), [['red', '组件情况未知：无法确认执行记录、审批、沙箱是否为产品自带']]);
  assert.deepEqual(selectBanners({ connection: { kind: 'connecting' }, hello: null }, fmt), []);
});

test('[E-01] 断开：灰条写最后更新于几点；没收到过任何帧就如实说', () => {
  const since = { kind: 'disconnected' as const, since: 5, lastFrameAt: 36_310_000, attempt: 1 };
  const [first] = selectBanners({ connection: since, hello: hello() }, fmt);
  assert.equal(first?.tone, 'gray');
  assert.equal(first?.text, '与本机服务断开 · 最后更新于 T36310000');
  const never = selectBanners({ connection: { kind: 'disconnected', since: 5, attempt: 1 }, hello: hello() }, fmt);
  assert.equal(never[0]?.text, '与本机服务断开 · 还没有收到过数据');
});

test('[E-01] 重新同步：灰条“正在重新同步”', () => {
  const [first] = selectBanners({ connection: { kind: 'resyncing', reason: 'too_far_behind' }, hello: hello() }, fmt);
  assert.equal(first?.text, '正在重新同步');
});

test('[E-01] 仅在可信网络使用：只在 hello.transport 是 lan_plain 时，灰色', () => {
  const [b] = selectBanners({ connection: live, hello: hello({ transport: 'lan_plain' }) }, fmt);
  assert.deepEqual([b?.tone, b?.text], ['gray', '仅在可信网络使用']);
  assert.deepEqual(selectBanners({ connection: live, hello: hello({ transport: 'lan_tls' }) }, fmt), []);
});

test('[E-01] 数据目录权限不对：红色，不能关；只在桌面窗口', () => {
  const desktop = selectBanners({ connection: live, hello: hello({ warnings: ['data_dir_permissions'] }) }, fmt);
  assert.deepEqual(desktop.map((b) => [b.tone, b.text, b.closable]), [['red', '数据目录别的用户也能读写，请按说明修正', false]]);
  const phone = selectBanners({ connection: live, hello: hello({ warnings: ['data_dir_permissions'], session: { scope: 'device' } }) }, fmt);
  assert.deepEqual(phone, []);
});

test('[E-01] 叠放顺序：断开在最上，接着组件，再是网络，最后数据目录；每条有稳定的 id', () => {
  const h = hello({ transport: 'lan_plain', warnings: ['data_dir_permissions'] }, [entry('journal', 'test.j', false)]);
  const list = selectBanners({ connection: { kind: 'disconnected', since: 1, lastFrameAt: 2, attempt: 1 }, hello: h }, fmt);
  assert.deepEqual(list.map((b) => b.id), ['disconnected', 'component.journal', 'lan_plain', 'data_dir_permissions']);
});

test('[E-01] 超过 3 条折叠成“还有 N 条”；3 条以内全显示', () => {
  const banners: Banner[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, tone: 'gray', text: id, closable: false }));
  assert.deepEqual(collapseBanners(banners.slice(0, 3)), { shown: banners.slice(0, 3), hidden: 0 });
  assert.deepEqual(collapseBanners(banners), { shown: banners.slice(0, 3), hidden: 2 });
});

test('[E-01] 顶栏连接处的文字', () => {
  const label = (state: ConnectionState): string => connectionLabel(state);
  assert.equal(label({ kind: 'connecting' }), '正在连接');
  assert.equal(label({ kind: 'catching_up', from: 3 }), '正在补齐');
  assert.equal(label(live), '已连接');
  assert.equal(label({ kind: 'disconnected', since: 1, attempt: 1 }), '已断开');
  assert.equal(label({ kind: 'unauthorized', reason: 'expired' }), '登录已失效');
  assert.equal(label({ kind: 'resyncing', reason: 'projection_changed' }), '正在重新同步');
});

test('[E-01] 被拒绝（不可重试的 403，client 已停止重连）：红条写服务端的话，小字写错误码，带“重新连接”', () => {
  const [banner] = selectBanners({ connection: { kind: 'rejected', status: 403, code: 'bad_host', message: '主机名不在白名单里' }, hello: hello() }, fmt);
  assert.equal(banner?.id, 'rejected');
  assert.equal(banner?.tone, 'red');
  assert.equal(banner?.closable, false);
  assert.equal(banner?.text, '本机服务拒绝了这个连接：主机名不在白名单里');
  assert.equal(banner?.detail, 'bad_host');
  assert.deepEqual(banner?.action, { kind: 'reconnect', label: '重新连接' });
});
