// Excess time compression (04 Section 4.6, D-04) determination and cut. Summary call, written agent.context_compacted It's done by the circle.

/** 04 Default value for Section 3.7, modified in settings.*/
export interface CompactionLimits {
  /** The ratio above capacity is compressed first.*/
  trigger: number;
  /** Keep the last few steps as they are.*/
  keepSteps: number;
  /** The percentage of the total remaining steps above capacity is less than one step, at least.*/
  keepMaxShare: number;
  /** The percentage estimated after compression to be still above capacity has failed (in the case of the United States of America)context_overflow). */
  overflow: number;
}

export const COMPACTION_DEFAULTS: Readonly<CompactionLimits> = { trigger: 0.7, keepSteps: 6, keepMaxShare: 0.25, overflow: 0.9 };

export function tokensForBytes(bytes: number): number {
  return Math.ceil(bytes / 3);
}

/** Last call for actual input token Adds new content UTF-8 Bytes divided by 3 to round; no first call has the former, all valued by bytes.*/
export function estimateContext(input: { lastInputTokens?: number; newBytes: number }): number {
  return (input.lastInputTokens ?? 0) + tokensForBytes(input.newBytes);
}

export function needsCompaction(estTokens: number, capacity: number, limits: CompactionLimits = COMPACTION_DEFAULTS): boolean {
  return estTokens > capacity * limits.trigger;
}

export function overflowAfterCompaction(estTokens: number, capacity: number, limits: CompactionLimits = COMPACTION_DEFAULTS): boolean {
  return estTokens > capacity * limits.overflow;
}

export interface CompactionPlan {
  /** Steps (with two ends) replaced by summary, i.e.agent.context_compacted.replacedSteps. */
  replace: { from: number; to: number };
  /** Keep it as it is from this moment on.*/
  keepFromStep: number;
}

/**
 * steps It's not replaced by a summary.history Step by step, step by step. No earlier step can replace return.null (See compactionAction).
 */
export function planCompaction(
  input: { steps: readonly { step: number; estTokens: number }[]; capacity: number },
  limits: CompactionLimits = COMPACTION_DEFAULTS,
): CompactionPlan | null {
  const { steps, capacity } = input;
  let keep = Math.min(limits.keepSteps, steps.length);
  const tail = (k: number): number => steps.slice(steps.length - k).reduce((sum, s) => sum + s.estTokens, 0);
  while (keep > 1 && tail(keep) > capacity * limits.keepMaxShare) keep -= 1;
  const first = steps[0];
  const lastReplaced = steps[steps.length - keep - 1];
  const firstKept = steps[steps.length - keep];
  if (first === undefined || lastReplaced === undefined || firstKept === undefined) return null;
  return { replace: { from: first.step, to: lastReplaced.step }, keepFromStep: firstKept.step };
}

export type CompactionAction = { kind: 'call' } | { kind: 'compact'; plan: CompactionPlan } | { kind: 'overflow' };

/**
 * (d) What is done before the model is called (04 Section 4.6): no more than the trigger line is routinely called; more than the compression;
 * The steps that have not been replaced are kept uncompressed in the few steps to be kept, and estimates are not successful until the spill line is exceeded, or they are called as usual.
*/
export function compactionAction(
  input: { estTokens: number; capacity: number; steps: readonly { step: number; estTokens: number }[] },
  limits: CompactionLimits = COMPACTION_DEFAULTS,
): CompactionAction {
  if (!needsCompaction(input.estTokens, input.capacity, limits)) return { kind: 'call' };
  const plan = planCompaction(input, limits);
  if (plan !== null) return { kind: 'compact', plan };
  return overflowAfterCompaction(input.estTokens, input.capacity, limits) ? { kind: 'overflow' } : { kind: 'call' };
}
