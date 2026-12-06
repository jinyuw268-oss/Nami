// Default Model (01 § 7.2)defaultModel;03 Section 8.7: beginning value null (b) There is no basis for the incident; provider.default_model_set It's...modelRef Yes null- That means we're done.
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
