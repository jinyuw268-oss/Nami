// 测试也在范围里（11 第 3.2 节：packages/）。
import type { ModelText } from '@product/protocol';
export function peek(t: ModelText): string {
  return t.modelText; // expect: CR-12
}
