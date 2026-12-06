// 队列和管理接口抛的错，形状照契约（contracts 的 PolicyError，e55975c）；别的包按 name 认，details 只放 JSON 值。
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
