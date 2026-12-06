// 宿主的领域拒绝怎么回给界面（08 第 2.3 节）：dispatch 和设备限制共用这一份。
// 错误码表（protocol 的 API_ERRORS）里登记过的码一律放行，照表里的状态码和能否重试回；“领域.原因”按 kind 映射
// 两样都不是的码是宿主的缺陷，按 500 回，码本身不给界面。
import { alreadyResolvedDetails, API_ERRORS, domainErrorResponse, isDomainErrorCode, type GeneralErrorCode } from '@product/protocol';
import type { DomainRejection } from '../host.js';
import { failure, fromError, type ApiResponse } from './respond.js';

/** 只在本机服务内部用的领域码，不原样回给界面：policy.unknown_call 是内部错误。 */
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
