// Key check before writing (01 Section 6.5 6 moves; 10 Section 4.4 journal Export: Check every string in the event data, check the keyname.
// Saved Key: Whole batch rejected, one key to each secret.leak_blocked;This product token: replace and write.
// Where only the path is marked, the key name on the path has been replaced, and no output is given a key (10 Section 4.4 rule 6).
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
