// 密钥的匹配与替换（10 第 4.4 节规则 1 至 4）：（a）密钥库里保存的值，（b）secret-patterns.json 里的本产品令牌（（c）代理凭据已作废）。
// SecretRedactor 的 check、redact、stream 建在这上面；匹配目标由密钥库给（Vault.targets），本模块不碰密钥文件。
import { SECRET_PATTERNS, type SecretPattern } from '@product/protocol';

export const MIN_MATCH_LENGTH = 12;     // 规则 1：不足 12 个字符的不参与匹配
export const FRAGMENT_LENGTH = 16;      // 规则 2：任意连续 16 个字符的片段
export const FRAGMENT_MIN_VALUE = 24;   // 规则 2：不少于 24 个字符的值才认片段
const TOKEN_LENGTH = 47;                 // 前缀 4 个字符加 43 个

export interface Hit {
  kind: 'stored' | 'product_token';
  slot?: string;
  match: 'full' | 'fragment';
  start: number;
  end: number;
}

export interface MatchStream {
  push(chunk: string): string;
  flush(): string;
  readonly hits: Hit[];
}

interface Target { slot: string; value: string }

// 固定长度窗口的多项式滚动哈希（规则 5），模 2^32；哈希相同再精确比对。
const BASE = 0x01000193;

function windowHash(text: string, from: number): number {
  let h = 0;
  for (let i = from; i < from + FRAGMENT_LENGTH; i += 1) h = (Math.imul(h, BASE) + text.charCodeAt(i)) | 0;
  return h;
}

function topPower(): number {
  let p = 1;
  for (let i = 1; i < FRAGMENT_LENGTH; i += 1) p = Math.imul(p, BASE);
  return p;
}
const TOP = topPower();

function replacement(hit: Hit): string {
  return hit.kind === 'stored' ? `[已隐去：${hit.slot ?? ''}]` : '[已隐去：本产品令牌]';
}

export class SecretMatcher {
  readonly longest: number;
  private readonly targets: readonly Target[];
  private readonly windows = new Map<string, string>();   // 16 个字符的片段 → 密钥位
  private readonly hashes = new Set<number>();
  private readonly patterns: readonly { kind: 'product_token'; regex: RegExp }[];

  constructor(targets: readonly Target[], patterns: readonly SecretPattern[] = SECRET_PATTERNS) {
    this.targets = targets.filter((t) => t.value.length >= MIN_MATCH_LENGTH);
    for (const { slot, value } of this.targets) {
      if (value.length < FRAGMENT_MIN_VALUE) continue;
      for (let i = 0; i + FRAGMENT_LENGTH <= value.length; i += 1) {
        const piece = value.slice(i, i + FRAGMENT_LENGTH);
        if (!this.windows.has(piece)) this.windows.set(piece, slot);
        this.hashes.add(windowHash(value, i));
      }
    }
    this.patterns = patterns.flatMap((p) => (p.kind === 'product_token' ? [{ kind: p.kind, regex: new RegExp(p.regex, 'g') }] : []));
    this.longest = Math.max(TOKEN_LENGTH, ...this.targets.map((t) => t.value.length));
  }

  /** 全部命中，按起点排好、互不重叠；同一起点整值优先于片段，重叠的并进前一个。 */
  find(text: string): Hit[] {
    const found: Hit[] = [];
    for (const { slot, value } of this.targets) {
      for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + value.length)) {
        found.push({ kind: 'stored', slot, match: 'full', start: at, end: at + value.length });
      }
    }
    for (const { kind, regex } of this.patterns) {
      for (const m of text.matchAll(regex)) found.push({ kind, match: 'full', start: m.index, end: m.index + m[0].length });
    }
    found.push(...this.fragments(text));
    found.sort((a, b) => a.start - b.start || (a.match === b.match ? b.end - a.end : a.match === 'full' ? -1 : 1));
    const kept: Hit[] = [];
    for (const hit of found) {
      const last = kept.at(-1);
      if (last === undefined || hit.start >= last.end) kept.push(hit);
      else last.end = Math.max(last.end, hit.end);
    }
    return kept;
  }

  redact(text: string): { value: string; hits: Hit[] } {
    const hits = this.find(text);
    return { value: apply(text, hits), hits };
  }

  /** 规则 4：留住结尾最多 longest − 1 个字符；跨在放出边界上的命中整个留到下一次。 */
  stream(): MatchStream {
    let pending = '';
    let offset = 0;
    const hits: Hit[] = [];
    const release = (final: boolean): string => {
      const found = this.find(pending);
      let cut = final ? pending.length : Math.max(0, pending.length - (this.longest - 1));
      for (const hit of found) if (hit.start < cut && hit.end > cut) cut = hit.start;
      const out = found.filter((hit) => hit.end <= cut);
      const text = apply(pending.slice(0, cut), out);
      hits.push(...out.map((hit) => ({ ...hit, start: hit.start + offset, end: hit.end + offset })));
      pending = pending.slice(cut);
      offset += cut;
      return text;
    };
    return {
      push: (chunk) => {
        pending += chunk;
        return release(false);
      },
      flush: () => release(true),
      hits,
    };
  }

  // 连续命中的同一密钥位的窗口合成一段。
  private fragments(text: string): Hit[] {
    if (this.windows.size === 0 || text.length < FRAGMENT_LENGTH) return [];
    const out: Hit[] = [];
    let h = windowHash(text, 0);
    for (let i = 0; i + FRAGMENT_LENGTH <= text.length; i += 1) {
      if (i > 0) {
        h = (Math.imul(h - Math.imul(text.charCodeAt(i - 1), TOP), BASE) + text.charCodeAt(i + FRAGMENT_LENGTH - 1)) | 0;
      }
      if (!this.hashes.has(h)) continue;
      const slot = this.windows.get(text.slice(i, i + FRAGMENT_LENGTH));
      if (slot === undefined) continue;
      const last = out.at(-1);
      if (last !== undefined && last.slot === slot && i <= last.end) last.end = i + FRAGMENT_LENGTH;
      else out.push({ kind: 'stored', slot, match: 'fragment', start: i, end: i + FRAGMENT_LENGTH });
    }
    return out;
  }
}

function apply(text: string, hits: readonly Hit[]): string {
  let out = '';
  let at = 0;
  for (const hit of hits) {
    out += text.slice(at, hit.start) + replacement(hit);
    at = hit.end;
  }
  return out + text.slice(at);
}
