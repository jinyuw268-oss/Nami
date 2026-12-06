import type { SegmentKind } from '@product/contracts';

/** The context is defined in this order: the non-refrequent prefix, the prefix of the service provider (04 Section 4.1).*/
export const SEGMENT_ORDER: readonly SegmentKind[] = [
  'rules', 'identity', 'memory', 'skills_index', 'task', 'instructions', 'summary', 'history', 'inbox',
];
