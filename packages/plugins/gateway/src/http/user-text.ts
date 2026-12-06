// 1.1 Step 8 user_text Exports (08 Section 1.1; 10 Section 4.4 End of export schedule, SR-55: You have a mission, a message, a correction, a copy of the note, a key that you have saved in your memory.
// The whole thing is rejected. Back to 422.secret_in_text (details Which field?secret.leak_blocked (Remarks and quantities only, with no value; same key merged per minute).
// Only the following orders: other orders (secret.set, provider.save The string could have been a key or a part of it, not a "write you wrote".
import type { Clock, SecretRedactor } from '@product/contracts';
import type { EventDraft, JsonValue, SecretLeakBlockedData } from '@product/protocol';
import type { GatewayRecorder } from '../auth/desktop.js';
import { MinuteBatch } from '../server/minute-batch.js';
import { failure, type ApiResponse } from './respond.js';

/** Mission (construction, time-bound task request), message (responses to questions), correction (results to Agent"and the instructions, the changes, the approval of the notes, the memories.*/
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

  /** Returned on impact 422, returned on impact undefined. */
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

/** Each string leaf and its path (in a.b[0].c; keynames are not checked, keys are set by the interface.*/
function* strings(value: JsonValue, path: string): Generator<[string, string]> {
  if (typeof value === 'string') yield [path, value];
  else if (Array.isArray(value)) for (const [index, item] of value.entries()) yield* strings(item, `${path}[${index}]`);
  else if (value !== null && typeof value === 'object') for (const [key, item] of Object.entries(value)) yield* strings(item, path === '' ? key : `${path}.${key}`);
}
