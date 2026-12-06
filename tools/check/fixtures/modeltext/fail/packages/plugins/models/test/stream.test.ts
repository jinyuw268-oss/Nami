// The test is also in range (11 Section 3.2: packages/).
import type { ModelText } from '@product/protocol';
export function peek(t: ModelText): string {
  return t.modelText; // expect: CR-12
}
