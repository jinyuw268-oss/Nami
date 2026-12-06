// Not in the inventory directory: engines can use clocks.
import { decide } from './pure/decide.js';
export const engine = { decide, at: Date.now() };
