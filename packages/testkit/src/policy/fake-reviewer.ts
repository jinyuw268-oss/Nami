// FakeReviewer (11 Section 5.4; 05 Section 11): Press answers sequence first matching responses; only achieved Reviewer Interface, no references to plugins.
import type { Clock, Reviewer } from '@product/contracts';
import type { ActionCategory, GrantScope } from '@product/protocol';

export interface ReviewerAnswerWhen {
  category?: ActionCategory;
  summaryContains?: string;
}

export interface ReviewerAnswer {
  when: ReviewerAnswerWhen;
  decision: 'approve' | 'deny' | 'escalate';
  delayMs?: number;
  /** Script field: Official Reviewer No interface returns scope, policy Standing by for trial once (05 Section 11)*/
  scope?: GrantScope;
}

export interface ReviewerScript {
  format: 1;
  answers: ReviewerAnswer[];
}

export interface FakeReviewerOptions {
  id?: string;
  clock?: Clock;
}

function isActionCategory(value: unknown): value is ActionCategory {
  return typeof value === 'string';
}

function isGrantScope(value: unknown): value is GrantScope {
  return value === 'once' || value === 'task' || value === 'always';
}

function isDecision(value: unknown): value is ReviewerAnswer['decision'] {
  return value === 'approve' || value === 'deny' || value === 'escalate';
}

/** From JSON Script; field is thrown right, caller sets the path.*/
export function loadReviewerScript(raw: unknown): ReviewerScript {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('代审脚本要是对象');
  const obj = raw as Record<string, unknown>;
  if (obj['format'] !== 1) throw new Error('代审脚本 format 要是 1');
  if (!Array.isArray(obj['answers'])) throw new Error('代审脚本要有 answers 数组');
  const answers: ReviewerAnswer[] = obj['answers'].map((item, i) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) throw new Error(`answers[${i}] 要是对象`);
    const row = item as Record<string, unknown>;
    if (!isDecision(row['decision'])) throw new Error(`answers[${i}].decision 只能是 approve/deny/escalate`);
    const whenRaw = row['when'];
    if (whenRaw === null || typeof whenRaw !== 'object' || Array.isArray(whenRaw)) throw new Error(`answers[${i}].when 要是对象`);
    const whenObj = whenRaw as Record<string, unknown>;
    const when: ReviewerAnswerWhen = {};
    if (whenObj['category'] !== undefined) {
      if (!isActionCategory(whenObj['category'])) throw new Error(`answers[${i}].when.category 类型不对`);
      when.category = whenObj['category'];
    }
    if (whenObj['summaryContains'] !== undefined) {
      if (typeof whenObj['summaryContains'] !== 'string') throw new Error(`answers[${i}].when.summaryContains 要是字符串`);
      when.summaryContains = whenObj['summaryContains'];
    }
    const answer: ReviewerAnswer = { when, decision: row['decision'] };
    if (row['delayMs'] !== undefined) {
      if (typeof row['delayMs'] !== 'number' || !Number.isFinite(row['delayMs']) || row['delayMs'] < 0) {
        throw new Error(`answers[${i}].delayMs 要是非负有限数`);
      }
      answer.delayMs = row['delayMs'];
    }
    if (row['scope'] !== undefined) {
      if (!isGrantScope(row['scope'])) throw new Error(`answers[${i}].scope 只能是 once/task/always`);
      answer.scope = row['scope'];
    }
    return answer;
  });
  return { format: 1, answers };
}

function matches(when: ReviewerAnswerWhen, req: Parameters<Reviewer['review']>[0]): boolean {
  if (when.category !== undefined && when.category !== req.request.action.category) return false;
  if (when.summaryContains !== undefined && !req.request.action.summary.includes(when.summaryContains)) return false;
  return true;
}

export class FakeReviewer implements Reviewer {
  readonly id: string;
  readonly #answers: readonly ReviewerAnswer[];
  readonly #clock: Clock | undefined;

  constructor(script: ReviewerScript, opts: FakeReviewerOptions = {}) {
    if (script.format !== 1) throw new Error('代审脚本 format 要是 1');
    this.id = opts.id ?? 'fake-reviewer';
    this.#answers = script.answers;
    this.#clock = opts.clock;
  }

  async review(req: Parameters<Reviewer['review']>[0], signal: AbortSignal): Promise<Awaited<ReturnType<Reviewer['review']>>> {
    if (signal.aborted) throw signal.reason;
    const hit = this.#answers.find((answer) => matches(answer.when, req));
    if (hit === undefined) {
      return new Promise((_resolve, reject) => {
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    const delay = hit.delayMs ?? 0;
    if (delay > 0) {
      if (this.#clock === undefined) throw new Error('脚本带 delayMs 时要注入 Clock');
      await this.#clock.sleep(delay, signal);
    }
    return { decision: hit.decision, rationale: hit.decision };
  }
}
