// 宿主路由的公共写法（08 第 2.3、6.6 节 ②）：领域拒绝用返回值（CR-06），参数先过 protocol 的校验（CR-03），
// 交回 gateway 的值先过 JSON 校验（领域对象是接口类型，不能直接当 JsonValue 用）。
import type { CommandOutcome, HostOutcome, UserActor } from '@product/contracts';
import { json, type DomainErrorKind, type JsonValue, type Schema } from '@product/protocol';

export type Params = Record<string, JsonValue>;
export type Handler<T> = (params: Params, actor: UserActor) => Promise<HostOutcome<T>>;
export type QueryRoutes = Readonly<Record<string, Handler<JsonValue>>>;
export type CommandRoutes = Readonly<Record<string, Handler<CommandOutcome>>>;

const JSON_VALUE = json();

export function ok<T>(value: T): HostOutcome<T> {
  return { ok: true, value };
}

export function rejected(code: string, kind: DomainErrorKind, message: string, details?: Record<string, JsonValue>): HostOutcome<never> {
  return { ok: false, rejection: { code, kind, message, ...(details === undefined ? {} : { details }) } };
}

/** applied 回 200：事件已写入；accepted 回 202：结果以之后的事件为准（protocol 的 CommandResult）。 */
export function done(status: CommandOutcome['status'], data?: unknown): HostOutcome<CommandOutcome> {
  return ok(data === undefined ? { status } : { status, data: asJson(data) });
}

export function asJson(value: unknown): JsonValue {
  const checked = JSON_VALUE.check(value);
  if (!checked.ok) throw new Error(`交回本机接口的值不是 JSON：${checked.issues.map((i) => i.path).join('、')}`);
  return checked.value;
}

/** 没登记形状的路由由宿主校验字段（08 第 6.1 节）；不合格回 422 `<领域>.invalid_params`。 */
export async function withParams<P, T>(domain: string, schema: Schema<P>, params: Params, run: (value: P) => Promise<HostOutcome<T>>): Promise<HostOutcome<T>> {
  const checked = schema.check(params);
  if (!checked.ok) {
    return rejected(`${domain}.invalid_params`, 'invalid', '参数不合格', { issues: checked.issues.map((i) => ({ path: i.path, message: i.message })) });
  }
  return run(checked.value);
}
