import { k } from '@product/kernel'; // expect: E-01
import { s } from '@product/shell'; // expect: E-08
import { v } from '@product/service'; // expect: E-01
import { pad } from 'left-pad'; // expect: E-16
export const u = [k, s, v, pad];
