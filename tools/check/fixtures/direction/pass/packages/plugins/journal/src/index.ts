import { DatabaseSync } from 'node:sqlite';
import type { X } from '@product/contracts';
import { p } from '@product/projection';
import { v } from '@product/protocol';
export const journal = [DatabaseSync, p, v];
export type J = X;
