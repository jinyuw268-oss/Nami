// Effective authorization (Section 6.5): only valid, by creation number.WorldState.devices This piece is not yet. Caller doesn't make names.
import type { GrantState, WorldState } from '@product/projection';

export function activeGrants(world: WorldState): GrantState[] {
  return Object.values(world.grants)
    .filter((grant) => grant.status.value === 'active')
    .sort((a, b) => a.createdSeq - b.createdSeq || a.grantId.localeCompare(b.grantId));
}
