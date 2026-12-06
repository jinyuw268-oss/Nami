// One of the original language of the acceptance assertion: ask questions about an execution record (incident series) (11, section 8.1, point 4).
// 11 gave only names:`events(journal).has(type, where)`,`.before(a, b)`,`.absentAfter(type, where, after)`,`.count(type, n)`,
// `.overlap(spanA, spanB)`,`.pairs(startType, endType)`;parameters and returns value are shaped by P1-12 I'm gonna make it provisional. I'll get it changed as necessary.
// Enter only the event serial number, type, optional data and corr♪ So any one of them ♪EventEnvelope[ Chuckles ] It's all coming in directly.testkit You don't have to rely on it.protocol.
export interface RecordedEvent {
  readonly seq: number;
  readonly type: string;
  readonly data?: unknown;
  readonly corr?: string | undefined;
}

/** Object: Partially matched by field in event data (setable, arrays are matched by same length and item by item); function: whole event judged by function.*/
export type Where = Readonly<Record<string, unknown>> | ((event: RecordedEvent) => boolean);
export interface Selector { readonly type: string; readonly where?: Where | undefined }
/** Paragraph: Conformity from Article 1 from The event, after which the first match to Events (both ends, serial numbers).*/
export interface Span { readonly from: Selector; readonly to: Selector }
export interface PairReport { readonly pairs: number; readonly unmatchedStarts: readonly RecordedEvent[]; readonly unmatchedEnds: readonly RecordedEvent[]; readonly complete: boolean }

export interface EventQuery {
  find(type: string, where?: Where): RecordedEvent[];
  has(type: string, where?: Where): boolean;
  /** The number of events that match is exactly that.n. */
  count(type: string, n: number, where?: Where): boolean;
  /** a, b It's all happened, and...a First time in the world.b Before the first time.*/
  before(a: Selector, b: Selector): boolean;
  /** after It happened and it never happened again after it first appeared.type (plus)where (a) Events; after There's no way to judge without it. Here.false. */
  absentAfter(type: string, where: Where | undefined, after: Selector): boolean;
  /** The serial number of the two segments overlap; the head is missing or tail is missing false. */
  overlap(a: Span, b: Span): boolean;
  /** Start and End Match: Start tape corr Press corr Match, unsold.*/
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
