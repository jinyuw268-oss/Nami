// 每条路由由谁处理（表驱动，路由表增删时这里不用动）：别章的路由一律交给宿主；08 自己的几条在 gateway 里做，
// 少数要宿主做的（服务信息、停止服务、选文件夹）单列；推送的三条交给推送流；settings.set 由 gateway 写 settings.changed。
// 以后阶段的（配对、设备、局域网、实时画面的订阅、插件面板文件）回 501 unsupported。
import type { RouteSpec } from '@product/protocol';

export type Handling = 'local' | 'host' | 'stream' | 'page' | 'settings' | 'unsupported' | 'absent';

const PHASE7: readonly string[] = [
  'pairing.redeem', 'pairing.open', 'pairing.get', 'pairing.decide', 'pairing.cancel',
  'devices.list', 'devices.rename', 'devices.revoke', 'devices.unpairSelf', 'lan.get', 'lan.set',
];

const OVERRIDES: Readonly<Record<string, Handling>> = Object.freeze({
  'session.exchange': 'local',
  'session.end': 'local',
  'session.mintLoginCode': 'local',
  whoami: 'local',
  'service.info': 'host',
  'service.stop': 'host',
  'dialog.pickFolder': 'host',
  'static.get': 'page',
  'stream.open': 'stream',
  'stream.poll': 'stream',
  'stream.ws': 'absent',     // 只有引入 ws 依赖后才有（08 第 8.6 节）
  'settings.set': 'settings',
  ...Object.fromEntries(PHASE7.map((name) => [name, 'unsupported'])),
});

// TODO(P1-23-1) 'unsupported'：配对、设备、局域网和 6.7 表里阶段 7 的设置键（阶段 7 做）；实时画面的订阅、面板文件（02 的插件目录）随各自的阶段做。
export function handlingOf(route: Pick<RouteSpec, 'name' | 'owner' | 'kind'>): Handling {
  const fixed = OVERRIDES[route.name];
  if (fixed !== undefined) return fixed;
  return route.owner === '08' || route.kind === 'static' ? 'unsupported' : 'host';
}
