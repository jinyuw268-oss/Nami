// 协作编排抛给 08 的错误（04b 第 14 节 OrchestratorError）：08 把 code 映射成接口错误码，按 domain 回 409 并带回 current。
import type { OrchestratorError } from '@product/contracts';
import type { JsonValue } from '@product/protocol';

type Domain = NonNullable<OrchestratorError['domain']>;

export class OrchestratorFailure extends Error implements OrchestratorError {
  override readonly name = 'OrchestratorError';
  readonly code: OrchestratorError['code'];
  readonly problems?: string[];
  readonly domain?: Domain;
  readonly current?: JsonValue;

  constructor(code: OrchestratorError['code'], message: string, extra: { domain?: Domain; problems?: string[]; current?: JsonValue } = {}) {
    super(message);
    this.code = code;
    if (extra.domain !== undefined) this.domain = extra.domain;
    if (extra.problems !== undefined) this.problems = extra.problems;
    if (extra.current !== undefined) this.current = extra.current;
  }
}

/** 阶段 1 只做 solo（04b 第 1.3 节）；其余方法按阶段报“还没有”，不假装做了。 */
export function notYet(what: string, stage: number): OrchestratorFailure {
  return new OrchestratorFailure('invalid', `${what}在阶段 ${stage} 才有（04b 第 1.3 节）`);
}

/** guard 拒绝时执行记录抛的 JournalAppendError：原因是 guard 给的那句话。 */
export function guardReason(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'JournalAppendError' || !('reason' in error) || error.reason !== 'guard') return undefined;
  return error.message;
}
