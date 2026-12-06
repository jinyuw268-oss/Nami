// 本机服务内部抛的错（05 第 12.3 节后“抛的错”）。contracts 只有类型，认的时候按 name 判断。
// 两层的码分开：这里是内部的码，接口上回给界面的码以 08 第 2.3 节为准；前四个两层同名，08 原样回，policy.unknown_call 不原样回。
import type { GeneralErrorCode, JsonValue } from '@product/protocol';

/**
 * approval.invalid_answer（422）、approval.already_resolved（409，details 带已生效的 resolution，8.2）。
 * answer_not_allowed_for_device（403）：details.reason 是 answer_kind 或 hardening（8.2）；insufficient_scope（403）：details.reason 是 value（setMode 到 full_access）。
 * policy.unknown_call：要处理的对象找不到。recheck、intercept 找不到调用是内部错误，不出本机服务、写日志，万一冒出来按 500 internal；
 * previewPlan 找不到方案版本时 details.missing 区分：'plan' 回 404 not_found，'revision' 回 409 plan.revision_mismatch。
*/
export type PolicyErrorCode =
  | 'approval.invalid_answer' | 'approval.already_resolved'
  | Extract<GeneralErrorCode, 'answer_not_allowed_for_device' | 'insufficient_scope'>
  | 'policy.unknown_call';

export interface PolicyError extends Error {
  readonly name: 'PolicyError';
  readonly code: PolicyErrorCode;
  /** missing 只有 previewPlan 抛的 policy.unknown_call 带。 */
  readonly details?: (Readonly<Record<string, JsonValue>> & { readonly missing?: 'plan' | 'revision' }) | undefined;
}
