// 横幅层（07 第 4 节）：由 hello 的组件报告、连接状态和档位算出，每条有稳定的 id。
// 回放、装配漂移、代审、预算提醒要更多世界状态，随各自的阶段再加。
// 顺序从上到下：断开或被拒绝 → 完全放开 → 组件 → 可信网络 → 数据目录；同时出现叠放，超过 3 条折叠成“还有 N 条”。
import type { ConnectionState } from '@product/client';
import type { ApprovalMode, EpochMs } from '@product/protocol';
import { connectionLabelText, SLOT_CONSEQUENCES, SLOT_NAMES, TEXTS } from '../../text/texts.js';
import type { HelloFrame } from '../store.js';

export type BannerTone = 'gray' | 'red' | 'yellow' | 'blue_gray';

export interface Banner {
  readonly id: string;
  readonly tone: BannerTone;
  readonly text: string;
  /** 组件类、数据目录权限类不能关（07 第 4 节）；现有的几种都不能关，预算提醒等能关的随它们一起加。 */
  readonly closable: boolean;
  /** 条里的小字（被拒绝时写错误码）。 */
  readonly detail?: string;
  /** 条上的按钮；点了由界面去做，界面自己不重试。 */
  readonly action?: { readonly kind: 'reconnect'; readonly label: string };
}

export const MAX_BANNERS = 3;

export function connectionLabel(state: ConnectionState): string {
  return connectionLabelText(state.kind);
}

export function selectBanners(input: { connection: ConnectionState; hello: HelloFrame | null; mode?: ApprovalMode }, formatTime: (at: EpochMs) => string): Banner[] {
  const { connection, hello } = input;
  const banners: Banner[] = [];
  if (connection.kind === 'disconnected') {
    const text = connection.lastFrameAt === undefined ? TEXTS.disconnectedNever : TEXTS.disconnectedAt(formatTime(connection.lastFrameAt));
    banners.push({ id: 'disconnected', tone: 'gray', text, closable: false });
  } else if (connection.kind === 'rejected') {
    // 07 第 12.1 节：message 是服务端给的纯文本，按文本节点显示；client 已停止自动重连，点了才重新取快照。
    banners.push({ id: 'rejected', tone: 'red', text: TEXTS.rejected(connection.message), detail: connection.code, action: { kind: 'reconnect', label: TEXTS.reconnect }, closable: false });
  } else if (connection.kind === 'resyncing') {
    banners.push({ id: 'resyncing', tone: 'gray', text: TEXTS.resyncing, closable: false });
  }
  if (input.mode === 'full_access') {
    banners.push({ id: 'full_access', tone: 'red', text: TEXTS.fullAccessBanner, closable: false });
  }
  if (hello === null) {
    // 第一次连接中 hello 还没到是正常的；之后还没有，才说“未知”。
    if (connection.kind !== 'connecting') banners.push({ id: 'components_unknown', tone: 'red', text: TEXTS.componentsUnknown, closable: false });
  } else {
    for (const component of hello.components.components) {
      if (!component.protected || component.builtin) continue;
      const text = TEXTS.untrustedComponent(SLOT_NAMES[component.slot], component.plugin, component.version, SLOT_CONSEQUENCES[component.slot]);
      banners.push({ id: `component.${component.slot}`, tone: 'red', text, closable: false });
    }
    if (hello.transport === 'lan_plain') banners.push({ id: 'lan_plain', tone: 'gray', text: TEXTS.untrustedNetwork, closable: false });
    if (hello.warnings.includes('data_dir_permissions') && hello.session.scope === 'desktop') {
      banners.push({ id: 'data_dir_permissions', tone: 'red', text: TEXTS.dataDirPermissions, closable: false });
    }
  }
  return banners;
}

export function collapseBanners(banners: readonly Banner[], max: number = MAX_BANNERS): { shown: Banner[]; hidden: number } {
  return { shown: banners.slice(0, max), hidden: Math.max(0, banners.length - max) };
}
