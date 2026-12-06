// Errors thrown inside the service.contracts Only type. Press when you recognize.name Judge.
// Two layers are separated: this is the internal code, the code that is returned to the interface is based on Section 2.3; the first four layers are also named, and the same name is returned.policy.unknown_call Not exactly.
import type { GeneralErrorCode, JsonValue } from '@product/protocol';

/**
 * approval.invalid_answer (422), approval.already_resolved (409, details The one that is in force.resolution,8.2).
 * answer_not_allowed_for_device (403): details.reason Yes.answer_kind or hardening (8.2); insufficient_scope (403): details.reason Yes.value (setMode Present.full_access).
 * policy.unknown_call: The object to be handled cannot be found.recheck, intercept It's an internal error to find no call, not to serve, to write a log, and if you come out, press 500.internal;
 * previewPlan Cannot find a version of the scheme details.missing Distinction:'plan"Returning 404 not_found,'revision"Returning 409 plan.revision_mismatch.
*/
export type PolicyErrorCode =
  | 'approval.invalid_answer' | 'approval.already_resolved'
  | Extract<GeneralErrorCode, 'answer_not_allowed_for_device' | 'insufficient_scope'>
  | 'policy.unknown_call';

export interface PolicyError extends Error {
  readonly name: 'PolicyError';
  readonly code: PolicyErrorCode;
  /** missing Just...previewPlan Throw it.policy.unknown_call- Yeah.*/
  readonly details?: (Readonly<Record<string, JsonValue>> & { readonly missing?: 'plan' | 'revision' }) | undefined;
}
