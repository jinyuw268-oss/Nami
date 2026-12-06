// 有效授权（05 第 6.5 节）：只列还有效的，按创建序号排。设备名要 WorldState.devices，这一块还没有，调用方不编名字。
import type { GrantState, WorldState } from '@product/projection';

export function activeGrants(world: WorldState): GrantState[] {
  return Object.values(world.grants)
    .filter((grant) => grant.status.value === 'active')
    .sort((a, b) => a.createdSeq - b.createdSeq || a.grantId.localeCompare(b.grantId));
}
