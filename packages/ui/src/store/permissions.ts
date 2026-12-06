// 入口按谁能调显示（07 第 13.2 节，公告栏 2026-11-12 02:30 第 1 条）：设备令牌能调什么只看 protocol 的 routePermissions，
// 不在代码里写死“手机能做什么”。表里没有的名字不显示（默认拒绝）。权限改了表跟着变，入口自动跟着变。
import { routePermissions, type Permission } from '@product/protocol';

export type SessionScope = 'desktop' | 'device';

export function canUse(scope: SessionScope, route: string, table: Readonly<Record<string, Permission>> = routePermissions): boolean {
  const required = table[route];
  if (required === undefined) return false;
  return required === 'public' || required === 'device' || scope === 'desktop';
}
