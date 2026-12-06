// 审批判定里读模型文字报 E-03（整个 plugins/policy 包，不只 src/pure/）。
import type { ModelText } from '@product/protocol';
export function risky(reason: ModelText): boolean {
  return `${reason}`.length > 0; // expect: E-03
}
