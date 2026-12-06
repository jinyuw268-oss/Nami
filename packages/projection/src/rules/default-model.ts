// 默认模型（01 第 7.2 节 defaultModel；03 第 8.7 节）：初值 null，没有事件作依据；provider.default_model_set 的 modelRef 为 null 表示取消。
import type { ModelRef } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore } from './core.js';

export const defaultModel: Projector<Tracked<ModelRef | null>> = {
  name: 'defaultModel', version: 1,
  initial: () => ({ value: null, since: 0, basis: [] }),
  apply(state, event) {
    const e = asCore(event);
    return e.type === 'provider.default_model_set' ? track(e.data.modelRef, e) : state;
  },
};
