// Banded Layer (07 § 4): by hello The components report, the connection status and the slotting, and each is stable.id.
// Replay, assembly drift, review, budget reminder for more world states, and then the next phase.
// Order from top to bottom: Disconnect or reject → completely untie component → trusted network → data directory; overlaps over 3 folds into 'and'N"Long."
import type { ConnectionState } from '@product/client';
import type { ApprovalMode, EpochMs } from '@product/protocol';
import { connectionLabelText, SLOT_CONSEQUENCES, SLOT_NAMES, TEXTS } from '../../text/texts.js';
import type { HelloFrame } from '../store.js';

export type BannerTone = 'gray' | 'red' | 'yellow' | 'blue_gray';

export interface Banner {
  readonly id: string;
  readonly tone: BannerTone;
  readonly text: string;
  /** Component category, data directory permissions not to be disabled (07 Section 4); existing few cannot be closed, and budget alerts and so on add.*/
  readonly closable: boolean;
  /** Small words in a note (writes wrong code when rejected).*/
  readonly detail?: string;
  /** Buttons on the bar; do it by the interface, which does not try again.*/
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
    // 07 Section 12.1: message is the pure text given by the service, shown by text node; client The automatic reconnection has stopped, so the snapshots are reset.
    banners.push({ id: 'rejected', tone: 'red', text: TEXTS.rejected(connection.message), detail: connection.code, action: { kind: 'reconnect', label: TEXTS.reconnect }, closable: false });
  } else if (connection.kind === 'resyncing') {
    banners.push({ id: 'resyncing', tone: 'gray', text: TEXTS.resyncing, closable: false });
  }
  if (input.mode === 'full_access') {
    banners.push({ id: 'full_access', tone: 'red', text: TEXTS.fullAccessBanner, closable: false });
  }
  if (hello === null) {
    // In the first connection hello It's not normal; it's not known until then.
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
