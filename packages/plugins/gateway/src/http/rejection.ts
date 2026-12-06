// How does the host ' s domain refuse to be returned to the interface (08 Section 2.3): dispatch And the equipment is limited to sharing this.
// Error Table (%2)protocol It's...API_ERRORS The number of the number registered is always released, the status code in the form and whether it can be retried; "areas. Reasons" by kind Map
// Neither code is the host's fault. Press 500 back, the code itself is not an interface.
import { alreadyResolvedDetails, API_ERRORS, domainErrorResponse, isDomainErrorCode, type GeneralErrorCode } from '@product/protocol';
import type { DomainRejection } from '../host.js';
import { failure, fromError, type ApiResponse } from './respond.js';

/** The domain code used only within the service is not returned to the interface as it is: policy.unknown_call It's an internal error.*/
const INTERNAL_ONLY: readonly string[] = Object.freeze(['policy.unknown_call']);

function registered(code: string): code is GeneralErrorCode {
  return Object.hasOwn(API_ERRORS, code);
}

export function rejectionResponse(rejection: DomainRejection, errorId: () => string): ApiResponse {
  const { code, kind, message, details } = rejection;
  const extra = details === undefined ? {} : { details: { ...details } };
  const internal = (): ApiResponse => failure('internal', '本机服务出错了', { errorId: errorId() });
  if (INTERNAL_ONLY.includes(code) || code === 'internal') return internal();
  if (registered(code)) return failure(code, message, extra);
  if (!isDomainErrorCode(code)) return internal();
  if (code === 'approval.already_resolved' && !alreadyResolvedDetails.check(details ?? null).ok) return internal();
  return fromError(domainErrorResponse(code, kind, message, extra));
}
