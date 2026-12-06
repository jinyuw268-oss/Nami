// CR-09: References only protocol, contracts And the documents in the inventory.
import fs from 'node:fs'; // expect: CR-09
import { kernel } from '@product/kernel'; // expect: CR-09
import type { Plugin } from '@product/kernel'; // expect: CR-09
import { schema } from '@product/protocol';
import { port } from '@product/contracts';
import { helper } from './helper.js';
import { outside } from '../../kernel/src/index.js'; // expect: CR-09
import lodash from 'lodash'; // expect: CR-09
export { join } from 'node:path'; // expect: CR-09

export async function lazy(): Promise<unknown> {
  return import('node:os'); // expect: CR-09
}
export type Later = import('@product/kernel').Plugin; // expect: CR-09
export const all: unknown[] = [fs, kernel, schema, port, helper, outside, lodash];
export type P = Plugin;
