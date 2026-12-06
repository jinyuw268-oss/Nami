/// <reference types="node" /> // expect: CR-04
/// <reference lib="dom" /> // expect: CR-04
import { x } from '@product/contracts'; // expect: E-01
import fs from 'node:fs'; // expect: CR-04
import path from 'path'; // expect: CR-04
import { createElement } from 'react'; // expect: CR-04
export const a = [x, fs, path, createElement];
