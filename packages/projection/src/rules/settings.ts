// 设置的推算规则（01 第 7.2 节 WorldState.settings；08 第 6.7 节的键）：只由 settings.changed 推算，键就是设置键，值原样记（Tracked<JsonValue>）。
// 没改过的键不在 settings 里，读的一方取 08 第 6.7 节表里的默认值：commandSandboxSettings 给出命令沙箱四项（exec.*）带默认值、
// 校验过形状的当前值（界面 → settings.set → settings.changed → 这里 → 执行一侧读到当前值）。
// 暂定：值的形状不对（不是字符串数组、不是布尔）时按默认值读，不抛错——写入前由 settings.set 校验，这里只防坏数据把推算带崩。
// 没带键或值的记录跳过：状态里不留值为 undefined 的键（规范化 JSON 写不进）。
import type { EventEnvelope, JsonValue } from '@product/protocol';
import type { Projector } from '../projection.js';
import { sameValue } from '../basis.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch } from './core.js';

export type Settings = Record<string, Tracked<JsonValue>>;

export const settings: Projector<Settings> = {
  name: 'settings', version: 1,
  initial: () => ({}),
  apply(state, event: EventEnvelope) {
    const e = asCore(event);
    if (e.type !== 'settings.changed') return state;
    const key: unknown = e.data.key;
    const value = e.data.value;
    if (typeof key !== 'string' || value === undefined) return state;
    const current = state[key];
    if (current !== undefined && sameValue(current.value, value)) return state;
    return patch(state, key, track(value, e));
  },
};

/** 命令沙箱四项的当前值（06 第 4.2 节只对以后启动的运行生效，所以由启动时的一方现读）。默认值见 08 第 6.7 节。 */
export interface CommandSandboxSettings {
  denyRead: string[]; allowUnixSockets: string[]; allowLocalBinding: boolean; netAllowAll: boolean;
}

function strings(value: JsonValue | undefined): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item !== '') ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function commandSandboxSettings(world: { readonly settings: Readonly<Settings> }): CommandSandboxSettings {
  const at = (key: string): JsonValue | undefined => world.settings[key]?.value;
  return {
    denyRead: strings(at('exec.denyRead')), allowUnixSockets: strings(at('exec.allowUnixSockets')),
    allowLocalBinding: at('exec.allowLocalBinding') === true, netAllowAll: at('exec.netAllowAll') === true,
  };
}
