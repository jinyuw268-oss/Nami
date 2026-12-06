// The list of exemptions points to the entry here, which allows the entry to be reported itself.E-03 (See expect.json).
import type { ModelText } from '@product/protocol';
export function size(text: ModelText): number {
  return text.modelText.length;
}
