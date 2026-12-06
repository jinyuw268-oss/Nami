// Public description of host route (08 Section 2.3, 6.6 2: Fields refuse return value (CR-06) and parameters before protocol Validation (%2)CR-03),
// Return gateway♪ First value ♪JSON Validation (areas for interface type, not direct JsonValue- I'll use it.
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

/** applied Back 200: Events are written; accepted The results are based on subsequent events (see A/AC.254/5/Add.1 and Corr.1).protocol It's...CommandResult). */
export function done(status: CommandOutcome['status'], data?: unknown): HostOutcome<CommandOutcome> {
  return ok(data === undefined ? { status } : { status, data: asJson(data) });
}

export function asJson(value: unknown): JsonValue {
  const checked = JSON_VALUE.check(value);
  if (!checked.ok) throw new Error(`交回本机接口的值不是 JSON：${checked.issues.map((i) => i.path).join('、')}`);
  return checked.value;
}

/** The unregistered shape of the road is checked by the host (08 Section 6.1); the failure to qualify returns 422 `area'.invalid_params '.*/
export async function withParams<P, T>(domain: string, schema: Schema<P>, params: Params, run: (value: P) => Promise<HostOutcome<T>>): Promise<HostOutcome<T>> {
  const checked = schema.check(params);
  if (!checked.ok) {
    return rejected(`${domain}.invalid_params`, 'invalid', '参数不合格', { issues: checked.issues.map((i) => ({ path: i.path, message: i.message })) });
  }
  return run(checked.value);
}
