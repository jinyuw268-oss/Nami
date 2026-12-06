// The extrapolation rule set (01 Section 7.2)WorldState.settings;08 Key to sect. 6.7: only by settings.changed Generate, the key is the set key, the value is the original (Tracked<JsonValue>).
// The unaltered key is not here.settings, the reading party takes the default value in the Table of Section 6.7: commandSandboxSettings Give command sandboxes four ()exec.*) with default value,
// Verify the current value of the shape (interface →)settings.set → settings.changed Here, here, here. Here, here, here, here.
// Tentative: values are not in the right shape (not string arrays, not Boolean) read by default, without error -- by settings.set Check, it's only against bad data that the extrapolation drops.
// Recording without keys or values skips: no value in status is undefined Keys (Adjusted)JSON I can't write it.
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

/** Orders the current value of four sandboxes (Section 4.2 only effective for operations that are to be started later, so read by the party at the time of commencement). The default value is found in Section 6.7.*/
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
