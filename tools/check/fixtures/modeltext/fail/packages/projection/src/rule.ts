// Read the model text in the extrapolation E-03.
import type { ModelText } from '@product/protocol';
export function claimsDone(text: ModelText): boolean {
  return text.modelText.includes('完成'); // expect: E-03
}
