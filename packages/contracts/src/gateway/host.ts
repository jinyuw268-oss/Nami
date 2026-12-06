// gateway 调宿主的那组方法（08 第 6.6 节 ②：command、query、subscribe，加 hello 要的末尾序号和组件报告）。
// 草稿取自 G 在 plugins/gateway 里的定义；head、subscribe 与 Journal 同签名，components 与内核的组件报告同形，宿主照这一份接。
// 领域拒绝是预期的失败，用返回值表达（CR-06），映射成 08 第 2.3 节的领域码。
import type { ActorRef, CommandResult, ComponentsReport, DomainErrorKind, EventEnvelope, JsonValue, Seq } from '@product/protocol';

/** 本章按凭据和 Idempotency-Key 填（08 第 1 节、7.2 第 7 条）：桌面会话不带 deviceId，设备令牌带。 */
export type UserActor = Extract<ActorRef, { kind: 'user' }>;

export interface DomainRejection {
  /**
 * 领域.原因；或 protocol 错误码表（API_ERRORS）里登记过的码，如四个本人确认码、root_tasks_running，照表里的状态码回。
 * 两样都不是的码，本机接口按 500 回。
*/
  readonly code: string;
  /** guard → 409，invalid → 422，not_found → 404。 */
  readonly kind: DomainErrorKind;
  readonly message: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

export type HostOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly rejection: DomainRejection };

/** commandId、replayed 由 gateway 按 Idempotency-Key 填。 */
export type CommandOutcome = Omit<CommandResult<JsonValue>, 'commandId' | 'replayed'>;

export interface GatewayHost {
  /** 名字和参数取 protocol 的 QueryMap；权限在宿主这边只核对 actor 的形状。 */
  query(name: string, params: Record<string, JsonValue>, actor: UserActor): Promise<HostOutcome<JsonValue>>;
  /** 名字和参数取 protocol 的 CommandMap。 */
  command(name: string, params: Record<string, JsonValue>, actor: UserActor): Promise<HostOutcome<CommandOutcome>>;
  /** 执行记录此刻的末尾序号（hello.headSeq）。 */
  head(): Seq;
  /** 推送永远在落盘之后；先补发 afterSeq 之后的，再实时推；返回的函数取消订阅（01 第 8.2 节）。 */
  subscribe(afterSeq: Seq, sink: (event: EventEnvelope) => void): () => void;
  components(): ComponentsReport;
}
