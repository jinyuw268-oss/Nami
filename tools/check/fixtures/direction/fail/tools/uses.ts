import { a } from '@product/protocol';
import { b } from '@product/contracts'; // expect: E-16
import { c } from '@product/protocol/src/index.js'; // expect: CR-04
import { d } from '../packages/projection/src/index.js'; // expect: CR-04
import { e } from '@product/nonexistent'; // expect: CR-04
export const all = [a, b, c, d, e];
