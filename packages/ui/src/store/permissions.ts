// Enter the entrance by whom it can be displayed (07 sect. 13.2, Bulletin Board 2026-11-12 0230 Art. 1): the device tokens can be used only to see what they are.protocol It's...routePermissions,
// "What can a phone do without writing it in code?" No names on the list. Permissions changed the watch, the entrance automatically changed.
import { routePermissions, type Permission } from '@product/protocol';

export type SessionScope = 'desktop' | 'device';

export function canUse(scope: SessionScope, route: string, table: Readonly<Record<string, Permission>> = routePermissions): boolean {
  const required = table[route];
  if (required === undefined) return false;
  return required === 'public' || required === 'device' || scope === 'desktop';
}
