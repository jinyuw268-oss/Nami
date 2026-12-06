// 验收的断言原语之一：对一份执行记录（事件数组）问问题（11 第 8.1 节第 4 点）。
// 11 只给了名字：`events(journal).has(type, where)`、`.before(a, b)`、`.absentAfter(type, where, after)`、`.count(type, n)`、
// `.overlap(spanA, spanB)`、`.pairs(startType, endType)`；参数和返回值的形状是 P1-12 暂定的，条目写多了以后再按需要改。
// 输入只要求事件有序号、类型、可选的数据与 corr，所以任何一份 EventEnvelope[] 都能直接传进来，testkit 不必依赖 protocol。
export interface RecordedEvent {
  readonly seq: number;
  readonly type: string;
  readonly data?: unknown;
  readonly corr?: string | undefined;
}

/** 对象：按事件数据里的字段做部分匹配（可嵌套，数组要长度相同再逐项部分匹配）；函数：由函数判断整条事件。 */
export type Where = Readonly<Record<string, unknown>> | ((event: RecordedEvent) => boolean);
export interface Selector { readonly type: string; readonly where?: Where | undefined }
/** 一段：从第一条符合 from 的事件，到它之后第一条符合 to 的事件（含两端，按序号）。 */
export interface Span { readonly from: Selector; readonly to: Selector }
export interface PairReport { readonly pairs: number; readonly unmatchedStarts: readonly RecordedEvent[]; readonly unmatchedEnds: readonly RecordedEvent[]; readonly complete: boolean }

export interface EventQuery {
  find(type: string, where?: Where): RecordedEvent[];
  has(type: string, where?: Where): boolean;
  /** 符合的事件数正好是 n。 */
  count(type: string, n: number, where?: Where): boolean;
  /** a、b 都发生过，且 a 第一次出现在 b 第一次出现之前。 */
  before(a: Selector, b: Selector): boolean;
  /** after 发生过，且在它第一次出现之后没有再出现 type（加 where）的事件；after 没发生过就无从判断，给 false。 */
  absentAfter(type: string, where: Where | undefined, after: Selector): boolean;
  /** 两段的序号区间有交叠；任一段缺头或缺尾给 false。 */
  overlap(a: Span, b: Span): boolean;
  /** 开始与结束配对：开始带 corr 的按 corr 配，不带的按先后配。 */
  pairs(startType: string, endType: string): PairReport;
}

function subset(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((item: unknown, i) => subset(actual[i], item));
  }
  if (typeof expected === 'object' && expected !== null) {
    if (typeof actual !== 'object' || actual === null || Array.isArray(actual)) return false;
    const have = new Map(Object.entries(actual));
    return Object.entries(expected).every(([key, value]) => have.has(key) && subset(have.get(key), value));
  }
  return actual === expected;
}

function matches(event: RecordedEvent, type: string, where?: Where): boolean {
  if (event.type !== type) return false;
  if (where === undefined) return true;
  return typeof where === 'function' ? where(event) : subset(event.data, where);
}

export function events(list: readonly RecordedEvent[]): EventQuery {
  const ordered = [...list].sort((a, b) => a.seq - b.seq);
  const find = (type: string, where?: Where): RecordedEvent[] => ordered.filter((event) => matches(event, type, where));
  const first = (s: Selector): RecordedEvent | undefined => find(s.type, s.where)[0];
  const bounds = (span: Span): { start: number; end: number } | undefined => {
    const from = first(span.from);
    if (from === undefined) return undefined;
    const to = find(span.to.type, span.to.where).find((event) => event.seq >= from.seq);
    return to === undefined ? undefined : { start: from.seq, end: to.seq };
  };
  return {
    find,
    has: (type, where) => find(type, where).length > 0,
    count: (type, n, where) => find(type, where).length === n,
    before(a, b) {
      const [x, y] = [first(a), first(b)];
      return x !== undefined && y !== undefined && x.seq < y.seq;
    },
    absentAfter(type, where, after) {
      const anchor = first(after);
      return anchor !== undefined && !find(type, where).some((event) => event.seq > anchor.seq);
    },
    overlap(a, b) {
      const [x, y] = [bounds(a), bounds(b)];
      return x !== undefined && y !== undefined && x.start <= y.end && y.start <= x.end;
    },
    pairs(startType, endType) {
      const ends = new Set(find(endType));
      const unmatchedStarts: RecordedEvent[] = [];
      let pairs = 0;
      for (const start of find(startType)) {
        const end = [...ends].find((candidate) => candidate.seq > start.seq && (start.corr === undefined ? candidate.corr === undefined : candidate.corr === start.corr));
        if (end === undefined) {
          unmatchedStarts.push(start);
        } else {
          ends.delete(end);
          pairs += 1;
        }
      }
      const unmatchedEnds = [...ends];
      return { pairs, unmatchedStarts, unmatchedEnds, complete: unmatchedStarts.length === 0 && unmatchedEnds.length === 0 };
    },
  };
}
