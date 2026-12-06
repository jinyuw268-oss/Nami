// 1.1 第 8 步的 user_text 出口（08 第 1.1 节；10 第 4.4 节出口表末行，SR-55）：你在任务、消息、纠偏、审批附言、记忆里写了已保存的密钥，
// 整条拒收，回 422 secret_in_text（details 只说是哪个字段），写 secret.leak_blocked（只记出处和数量，不含值；同一密钥位每分钟合并）。
// 只查下面这几条命令：别的命令（secret.set、provider.save 等）的字符串本来就可能是密钥值或其中一段，不是“你写的文字”。
import type { Clock, SecretRedactor } from '@product/contracts';
import type { EventDraft, JsonValue, SecretLeakBlockedData } from '@product/protocol';
import type { GatewayRecorder } from '../auth/desktop.js';
import { MinuteBatch } from '../server/minute-batch.js';
import { failure, type ApiResponse } from './respond.js';

/** 任务（建任务、定时里的任务要求）、消息（回答提问）、纠偏（给 Agent 的指示、改方案）、审批附言、记忆。 */
export const USER_TEXT_ROUTES: ReadonlySet<string> = new Set([
  'task.create', 'schedule.save', 'message.send', 'agent.instruct', 'plan.revise', 'approval.resolve', 'memory.update',
]);

export interface UserTextDeps {
  readonly secrets: Pick<SecretRedactor, 'check'>;
  readonly clock: Clock;
  readonly record: GatewayRecorder;
}

type Leak = Omit<SecretLeakBlockedData, 'count'>;

export class UserTextGuard {
  readonly #deps: UserTextDeps;
  readonly #batch: MinuteBatch<Leak>;

  constructor(deps: UserTextDeps) {
    this.#deps = deps;
    this.#batch = new MinuteBatch<Leak>(deps.clock, (entries) => {
      for (const { value, count } of entries) deps.record.record(leakDraft({ ...value, count }));
    });
  }

  /** 命中就返回 422；没命中返回 undefined。 */
  check(route: string, params: Record<string, JsonValue>): ApiResponse | undefined {
    if (!USER_TEXT_ROUTES.has(route)) return undefined;
    let field: string | undefined;
    for (const [path, text] of strings(params, '')) {
      for (const hit of this.#deps.secrets.check(text)) {
        field ??= path;
        const leak: Leak = {
          outlet: 'user_text', kind: hit.kind, ...(hit.slot === undefined ? {} : { slot: hit.slot }), producer: 'gateway', fieldPath: path, firstAt: this.#deps.clock.now(),
        };
        this.#batch.add(`${hit.kind}|${hit.slot ?? ''}`, leak);
      }
    }
    return field === undefined ? undefined : failure('secret_in_text', '你写的文字里有已保存的密钥，没有受理；请删掉那段再发', { details: { field } });
  }

  flush(): void {
    this.#batch.flush();
  }
}

function leakDraft(data: SecretLeakBlockedData): EventDraft {
  return { type: 'secret.leak_blocked', provenance: 'observed', actor: { kind: 'system', module: 'gateway' }, scope: {}, data: { ...data } };
}

/** 每个字符串叶子和它的路径（a.b[0].c）；键名不查，键是界面定的不是你写的。 */
function* strings(value: JsonValue, path: string): Generator<[string, string]> {
  if (typeof value === 'string') yield [path, value];
  else if (Array.isArray(value)) for (const [index, item] of value.entries()) yield* strings(item, `${path}[${index}]`);
  else if (value !== null && typeof value === 'object') for (const [key, item] of Object.entries(value)) yield* strings(item, path === '' ? key : `${path}.${key}`);
}
