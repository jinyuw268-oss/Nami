// 界面原样显示模型文字：在豁免清单里（tools/check/allow/modeltext.json）。
import type { ModelText } from '@product/protocol';
export function show(t: ModelText): string {
  return t.modelText;
}
