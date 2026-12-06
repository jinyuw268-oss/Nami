// Queue and manage error of the interface, shape by contract (contracts It's...PolicyError, e55975c;other packages press name Recognize, details Just play JSON Value
import type { PolicyError as PolicyErrorShape, PolicyErrorCode } from '@product/contracts';
import type { JsonValue } from '@product/protocol';

export type { PolicyErrorCode };

export class PolicyError extends Error implements PolicyErrorShape {
  override readonly name = 'PolicyError';
  readonly code: PolicyErrorCode;
  readonly details: Readonly<Record<string, JsonValue>> | undefined;
  constructor(code: PolicyErrorCode, message: string, details?: Readonly<Record<string, JsonValue>>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}
