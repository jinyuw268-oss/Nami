// 豁免清单里指向这里的条目放行了这一行，可条目本身报 E-03（见 expect.json）。
import type { ModelText } from '@product/protocol';
export function size(text: ModelText): number {
  return text.modelText.length;
}
