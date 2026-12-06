// 写入前的密钥检查（01 第 6.5 节第 6 步；10 第 4.4 节 journal 出口）：查事件数据里的每个字符串，键名也查。
// 已保存的密钥：整批拒绝，按密钥位各给一条 secret.leak_blocked 的数据；本产品令牌：替换后写入。
// 哪里命中只记路径，路径上的键名先替换过，任何输出都不带密钥值（10 第 4.4 节规则 6）。
import type { SecretHit, SecretRedactor } from '@product/contracts';
import type { EpochMs, EventDraft, JsonValue, Scope, SecretLeakBlockedData } from '@product/protocol';

export interface Blocked { data: SecretLeakBlockedData; scope: Scope }
export type Screened = { drafts: EventDraft[] } | { blocked: Blocked[] };

interface Found { hit: SecretHit; path: string }

function walk(redactor: SecretRedactor, value: JsonValue, path: string, found: Found[]): JsonValue {
  const text = (s: string, at: string): string => {
    const out = redactor.redact(s, 'journal');
    for (const hit of out.hits) found.push({ hit, path: at });
    return out.value;
  };
  if (typeof value === 'string') return text(value, path);
  if (Array.isArray(value)) return value.map((item, i) => walk(redactor, item, `${path}[${i}]`, found));
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, JsonValue> = {};
  for (const [rawKey, item] of Object.entries(value)) {
    const key = text(rawKey, path);
    out[key] = walk(redactor, item, `${path}.${key}`, found);
  }
  return out;
}

export function screenDrafts(redactor: SecretRedactor, drafts: readonly EventDraft[], producer: string, now: EpochMs): Screened {
  const blocked = new Map<string, Blocked>();
  const screened = drafts.map((draft): EventDraft => {
    const found: Found[] = [];
    const data = walk(redactor, draft.data as JsonValue, 'data', found);
    for (const { hit, path } of found) {
      if (hit.kind !== 'stored') continue;
      const key = hit.slot ?? '';
      const seen = blocked.get(key);
      if (seen !== undefined) seen.data.count += 1;
      else {
        blocked.set(key, {
          scope: draft.scope,
          data: { outlet: 'journal', kind: 'stored', ...(hit.slot === undefined ? {} : { slot: hit.slot }), producer, eventType: draft.type, fieldPath: path, count: 1, firstAt: now },
        });
      }
    }
    return found.length === 0 ? draft : { ...draft, data };
  });
  return blocked.size > 0 ? { blocked: [...blocked.values()] } : { drafts: screened };
}
