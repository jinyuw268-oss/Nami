import { j } from '@product/journal'; // expect: E-01
import { c } from '@product/contracts/dist/src/index.js'; // expect: CR-04
import { d } from '../../contracts/src/index.js'; // expect: CR-04
import { e } from 'electron'; // expect: E-08
import { n } from '@product/nope'; // expect: CR-04
import { t } from '@product/testkit'; // expect: CR-04
export const k = [j, c, d, e, n, t];
