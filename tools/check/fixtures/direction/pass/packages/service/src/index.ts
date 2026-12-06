import type { X } from '@product/contracts';
import { journal } from '@product/journal';
import { k } from '@product/kernel';
import type { policy } from '@product/policy';
export const s = [journal, k];
export type S = [X, typeof policy];
