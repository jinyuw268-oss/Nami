// 超长时压缩（04 第 4.6 节，D-04）的判定与切分。摘要调用、写 agent.context_compacted 由做事循环做。

/** 04 第 3.7 节的默认值，可在设置里改。 */
export interface CompactionLimits {
  /** 超过容量的这个比例就先压缩。 */
  trigger: number;
  /** 原样保留最近几步。 */
  keepSteps: number;
  /** 保留的那几步合计超过容量的这个比例时少留几步，至少留 1 步。 */
  keepMaxShare: number;
  /** 压缩后估算仍超过容量的这个比例，委派失败（context_overflow）。 */
  overflow: number;
}

export const COMPACTION_DEFAULTS: Readonly<CompactionLimits> = { trigger: 0.7, keepSteps: 6, keepMaxShare: 0.25, overflow: 0.9 };

export function tokensForBytes(bytes: number): number {
  return Math.ceil(bytes / 3);
}

/** 上一次调用实际的输入 token 数加新增内容的 UTF-8 字节数除以 3 向上取整；第一次调用没有前者，全部按字节估。 */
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
  /** 被摘要取代的步（含两端），即 agent.context_compacted.replacedSteps。 */
  replace: { from: number; to: number };
  /** 从这一步起原样保留。 */
  keepFromStep: number;
}

/**
 * steps 是还没被摘要取代的 history 各步，按步序递增。没有更早的步可以取代时返回 null（见 compactionAction）。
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
 * 调用模型之前做什么（04 第 4.6 节）：不超过触发线照常调用；超过就压缩；
 * 还没被取代的步都在要保留的几步里时不压缩，估算超过溢出线才失败，否则照常调用。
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
