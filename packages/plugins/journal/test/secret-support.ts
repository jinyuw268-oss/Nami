// 写入一侧密钥检查的测试辅助：按 10 第 4.4 节的接口做一个只认两个值的假脱敏器，和带 secret.leak_blocked 的目录。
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
 * 记下每个出口被调了几次；stream 按整段攒到 flush 再替换（够测“切在两块之间也认得出”）。
 * patternsOnly：密钥库“解不开”时的样子：只认本产品令牌的模式，不认已保存的密钥，也不抛错。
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
