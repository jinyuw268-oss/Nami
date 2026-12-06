// Real extrapolation model (07 Section 2.3): projection The world calculates and the quick check it produces.readWorldSnapshot, P1-09).
// The interface does not write the shape of the state of the world; the field is in one place, projection Riga, no change here.
import { createWorldProjection, readWorldSnapshot, type WorldState } from '@product/projection';
import type { WorldModel } from './world.js';

export const worldModel: WorldModel<WorldState> = { projection: createWorldProjection(), decode: readWorldSnapshot };
