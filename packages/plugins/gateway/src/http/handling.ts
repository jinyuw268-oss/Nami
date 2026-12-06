// Who handles each road (table driven, route added or deleted without moving): the route of the other chapter is given to the host; 08 has its own number in gateway In doing,
// A few separate columns (service information, stop service, folder selection) for the host; three pushes are given to the push stream; settings.set By gateway Write settings.changed.
// Back to later stages (matching, devices, local area networks, subscription to real-time images, plugin files) 501 unsupported.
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
  'stream.ws': 'absent',     // Only in ws Only after reliance (Section 8.6 of 08)
  'settings.set': 'settings',
  ...Object.fromEntries(PHASE7.map((name) => [name, 'unsupported'])),
});

// TODO (P1-23-1) 'unsupported': Set-up keys for Pair pairing, Devices, LAN and Stage 7 in Table 6.7 (Step 7); subscription to real-time images, panel files (boxes of 02) to follow their respective stages.
export function handlingOf(route: Pick<RouteSpec, 'name' | 'owner' | 'kind'>): Handling {
  const fixed = OVERRIDES[route.name];
  if (fixed !== undefined) return fixed;
  return route.owner === '08' || route.kind === 'static' ? 'unsupported' : 'host';
}
