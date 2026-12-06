// Error throwing collaborative organization to 08 (in %2)04b Section 14 OrchestratorError:08, put code Map to interface error code, press domain Back to 409 and bring back current.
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

/** Stage 1 Only solo (04b Section 1.3; the rest of the method is "not yet" by stage, without pretending to have done it.*/
export function notYet(what: string, stage: number): OrchestratorFailure {
  return new OrchestratorFailure('invalid', `${what}在阶段 ${stage} 才有（04b 第 1.3 节）`);
}

/** guard Execute record-painting on rejection JournalAppendError_: Reason guard That's the word.*/
export function guardReason(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'JournalAppendError' || !('reason' in error) || error.reason !== 'guard') return undefined;
  return error.message;
}
