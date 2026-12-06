// The most recent work folders (07 Section 5.4)N-14: From WorldState.usedWorkspaces (B (a) The most recent;
// The last one is selected by default in the new task input box, which can only be used on the cell phone (13.6).
import type { WorldState } from '@product/projection';

/** The most recent is in the front; the path line used at the same time does not change the order of the object key.*/
export function recentWorkspaces(world: WorldState, limit = 8): string[] {
  return Object.values(world.usedWorkspaces)
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((used) => used.path);
}
