// Writing test aids for side key check: press 10 Section 4.4 to make a false de-sensitizer with only two values, and tape secret.leak_blocked- The directories.
import type { RedactStream, Redacted, SecretHit, SecretRedactor } from '@product/contracts';
import { CONTRACT_CATALOG } from '@product/testkit';
import { coreEventCatalog, createEventCatalog, json, object, optional, string, type EventCatalog, type EventTypeSpec, type JsonValue } from '@product/protocol';

export const STORED = 'sk-test-stored-0123456789abcdef';
export const TOKEN = `ses_${'A'.repeat(43)}`;
export const SLOT = 'provider:deepseek';

const said: EventTypeSpec = {
  type: 'contract.said', v: 1, owner: '01', producers: ['orchestrator'], provenance: ['observed'], scope: [], corr: 'optional',
  payload: object({ text: string(), extra: optional(json()) }), modelText: [], blobs: 'none', durable: true,
};

const specs = [CONTRACT_CATALOG.get('contract.noted'), coreEventCatalog.get('secret.leak_blocked')].filter((s) => s !== undefined);
export const SECRET_CATALOG: EventCatalog = createEventCatalog('contract-secret-1', [said, ...specs]);

const STORED_TARGET = [STORED, { kind: 'stored', slot: SLOT }] as const;
const TOKEN_TARGET = [TOKEN, { kind: 'product_token' }] as const;

function find(text: string, targets: readonly (typeof STORED_TARGET | typeof TOKEN_TARGET)[] = [STORED_TARGET, TOKEN_TARGET]): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const [needle, hit] of targets) {
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      hits.push({ ...hit, match: 'full', start: at, end: at + needle.length });
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

function replace(text: string, patternsOnly = false): Redacted<string> {
  const hits = find(text, patternsOnly ? [TOKEN_TARGET] : undefined);
  let out = '';
  let from = 0;
  for (const hit of hits) {
    out += `${text.slice(from, hit.start)}[已隐去：${hit.kind === 'stored' ? hit.slot ?? '' : '本产品令牌'}]`;
    from = hit.end;
  }
  return { value: out + text.slice(from), hits };
}

/**
 * Note that each exit has been transferred several times; stream Saved by whole paragraph flush Replace.
 * patternsOnly The key library "can't untie": it's only the pattern of the token, it doesn't recognize the key that's saved, and it doesn't throw it wrong.
*/
export class FakeRedactor implements SecretRedactor {
  readonly version = '1';
  readonly outlets: string[] = [];
  readonly #patternsOnly: boolean;

  constructor(opts: { patternsOnly?: boolean } = {}) {
    this.#patternsOnly = opts.patternsOnly === true;
  }

  check(text: string): SecretHit[] {
    return find(text, this.#patternsOnly ? [TOKEN_TARGET] : undefined);
  }

  redact(text: string, outlet: string): Redacted<string> {
    this.outlets.push(outlet);
    return replace(text, this.#patternsOnly);
  }

  redactJson(value: JsonValue, outlet: string): Redacted<JsonValue> {
    this.outlets.push(outlet);
    const hits: SecretHit[] = [];
    const walk = (v: JsonValue): JsonValue => {
      if (typeof v === 'string') {
        const out = replace(v, this.#patternsOnly);
        hits.push(...out.hits);
        return out.value;
      }
      if (Array.isArray(v)) return v.map(walk);
      if (v === null || typeof v !== 'object') return v;
      return Object.fromEntries(Object.entries(v).map(([k, item]) => [walk(k) as string, walk(item)]));
    };
    return { value: walk(value), hits };
  }

  stream(outlet: string): RedactStream {
    this.outlets.push(outlet);
    let buffered = '';
    const hits: SecretHit[] = [];
    return {
      push: (chunk) => {
        buffered += chunk;
        return '';
      },
      flush: () => {
        const out = replace(buffered, this.#patternsOnly);
        hits.push(...out.hits);
        buffered = '';
        return out.value;
      },
      hits,
    };
  }
}
