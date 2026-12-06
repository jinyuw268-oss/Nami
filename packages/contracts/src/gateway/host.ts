// gateway The host group (08 Section 6.6: command, query, subscribe Plus hello The final serial number and component report of the requirement).
// Draft from G Yes.plugins/gateway (a) The definition in the definition; head, subscribe and Journal Signed, components Same as the kernel component report. Host's photo taken.
// Field rejection is an expected failure, expressed in return value (CR-06) Map to 08 Section 2.3 field code.
import type { ActorRef, CommandResult, ComponentsReport, DomainErrorKind, EventEnvelope, JsonValue, Seq } from '@product/protocol';

/** The present chapter is based on the evidence and Idempotency-Key Fill in (08 Section 1, 7.2 Article 7): Desktop sessions are not available deviceId The device belt.*/
export type UserActor = Extract<ActorRef, { kind: 'user' }>;

export interface DomainRejection {
  /**
 * (a) the area... cause; or protocol Error Table (%2)API_ERRORS The number of the person who has been registered in the register, like the four personal identification numbers, root_tasks_running- Go back to the status code.
 * Both codes. The interface's 500.
*/
  readonly code: string;
  /** guard → 409，invalid → 422，not_found → 404。 */
  readonly kind: DomainErrorKind;
  readonly message: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

export type HostOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly rejection: DomainRejection };

/** commandId, replayed By gateway Press Idempotency-Key Fill it up.*/
export type CommandOutcome = Omit<CommandResult<JsonValue>, 'commandId' | 'replayed'>;

export interface GatewayHost {
  /** Name and Parameter Take protocol It's...QueryMap; permissions only checked on host side actor The shape of the...*/
  query(name: string, params: Record<string, JsonValue>, actor: UserActor): Promise<HostOutcome<JsonValue>>;
  /** Name and Parameter Take protocol It's...CommandMap. */
  command(name: string, params: Record<string, JsonValue>, actor: UserActor): Promise<HostOutcome<CommandOutcome>>;
  /** Execute the final serial number of the moment in the record (in the end of the record)hello.headSeq). */
  head(): Seq;
  /** Pushing is always after the drop; first re-offence afterSeq, then push in real time; returns the function unsubscribes (01 § 8.2).*/
  subscribe(afterSeq: Seq, sink: (event: EventEnvelope) => void): () => void;
  components(): ComponentsReport;
}
