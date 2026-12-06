// The words on the authorized page are systematically written (05 Section 6.5). The description of the object is the same as the one on the approved card describeMatcher.
// Yes.deviceId But the world is not yet in shape.devices When you do not write a name for the device, write "Approval on a device".
import type { ActorRef, TextField } from '@product/protocol';
import type { Grant } from '@product/protocol';

export const GRANT_TEXTS = Object.freeze({
  title: '授权',
  note: '有效授权列在这里。撤销后，下一次同类操作会再问你。',
  empty: '还没有有效授权',
  team: '全队',
  you: '你批准',
  deviceUnknown: '在一台设备上批准',
  recorded: '系统记下的',
  fromApproval: '来自一次审批',
  fromSettings: '在设置里添加',
  revoke: '撤销',
  revoking: '撤销中',
});

export function deviceApproved(name: string): string {
  return `在${name}上批准`;
}

export function usesText(count: number): string {
  return `用过 ${count} 次`;
}

export function planOrigin(revision: number): string {
  return `方案第 ${revision} 版`;
}

export function agentApplies(name: string): string {
  return `这个 Agent：${name}`;
}

export function originText(origin: Grant['origin']): string {
  switch (origin.kind) {
    case 'approval': return GRANT_TEXTS.fromApproval;
    case 'settings': return GRANT_TEXTS.fromSettings;
    case 'plan': return planOrigin(origin.revision);
  }
}

/** Who gave it to? Not one without the name of the device.*/
export function approvedBy(actor: ActorRef, deviceName: string | undefined): string {
  if (actor.kind !== 'user') return GRANT_TEXTS.recorded;
  if (actor.deviceId === undefined) return GRANT_TEXTS.you;
  return deviceName === undefined ? GRANT_TEXTS.deviceUnknown : deviceApproved(deviceName);
}

export function plainName(name: TextField | undefined, fallback: string): string {
  return typeof name === 'string' ? name : fallback;
}
