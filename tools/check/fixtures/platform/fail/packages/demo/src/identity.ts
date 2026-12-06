import os from 'node:os';
import * as osns from 'os';
import { platform, release as rel } from 'node:os'; // expect: E-07, E-07
import { arch } from 'os'; // expect: E-07
export { release as osRelease } from 'node:os'; // expect: E-07
const a = process.platform; // expect: E-07
const b = process['arch']; // expect: E-07
const c = globalThis.process.platform; // expect: E-07
const proc = process;
const d = proc.arch; // expect: E-07
const { platform: p1 } = process; // expect: E-07
const { arch: a2 = 'x' } = process; // expect: E-07
const e = os.platform(); // expect: E-07
const f = osns.type(); // expect: E-07
const g = require('node:os').release(); // expect: E-07
const h = (await import('os')).arch(); // expect: E-07
const { type } = os; // expect: E-07
const i = navigator.platform; // expect: E-07
const j = self.navigator.userAgentData; // expect: E-07
const k = /Mac/.test(navigator.userAgent); // expect: E-07
const l = navigator.userAgent.match(/Win/); // expect: E-07
const ua = navigator.userAgent.toLowerCase();
const m = ua.includes('linux'); // expect: E-07
function f2({ platform: q } = process) { return q; } // expect: E-07
export const all = [platform, rel, arch, a, b, c, d, p1, a2, e, f, g, h, type, i, j, k, l, m, f2];
