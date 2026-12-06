// 真实的推算模型（07 第 2.3 节）：projection 的世界推算加它导出的快照校验（readWorldSnapshot，P1-09）。
// 界面不另写世界状态的形状；领域到了一个，projection 里加一个，这里不用改。
import { createWorldProjection, readWorldSnapshot, type WorldState } from '@product/projection';
import type { WorldModel } from './world.js';

export const worldModel: WorldModel<WorldState> = { projection: createWorldProjection(), decode: readWorldSnapshot };
