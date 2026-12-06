// Read the model text in the clearance.E-03 (The whole thing)plugins/policy Bags, more than that.src/pure/).
import type { ModelText } from '@product/protocol';
export function risky(reason: ModelText): boolean {
  return `${reason}`.length > 0; // expect: E-03
}
