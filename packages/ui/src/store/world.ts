// 注入的推算模型（07 第 2.3 节）：状态容器对推算后的世界泛型，B 线的 WorldState 合并之前测试用玩具模型（计划第 1 节）。
import type { Projected, Projection } from '@product/projection';
import type { Checked, Snapshot } from '@product/protocol';

/** 推算规则，加一个把快照校验成 Projected<S> 的函数（快照的 state 对 client 是不透明的；校验要对照外层的 atSeq、projectionVersion，所以整份快照交进去）。 */
export interface WorldModel<S> {
  readonly projection: Projection<S>;
  decode(snapshot: Snapshot): Checked<Projected<S>>;
}
