// The interface displays the model text as it is: in the list of exemptions (in the list of exemptions)tools/check/allow/modeltext.json).
import type { ModelText } from '@product/protocol';
export function show(t: ModelText): string {
  return t.modelText;
}
