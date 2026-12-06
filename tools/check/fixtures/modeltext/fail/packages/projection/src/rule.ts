// 推算里读模型文字报 E-03。
import type { ModelText } from '@product/protocol';
export function claimsDone(text: ModelText): boolean {
  return text.modelText.includes('完成'); // expect: E-03
}
