import type { SegmentKind } from '@product/contracts';

/** 上下文的段按这个顺序拼：不常变的在前，便于服务商的前缀缓存命中（04 第 4.1 节）。 */
export const SEGMENT_ORDER: readonly SegmentKind[] = [
  'rules', 'identity', 'memory', 'skills_index', 'task', 'instructions', 'summary', 'history', 'inbox',
];
