// Time, wait, random number only injected interface: report directly to the global or import level
import { setTimeout as sleep } from 'node:timers/promises'; // expect: CR-08
import { performance as perf } from 'node:perf_hooks'; // expect: CR-08
import { randomUUID, randomBytes as bytes, createHash } from 'node:crypto'; // expect: CR-08, CR-08
import * as nodeCrypto from 'node:crypto';
import timers from 'node:timers'; // expect: CR-08

export function a(): number {
  return Date.now(); // expect: CR-08
}

export const b = new Date(); // expect: CR-08
export const c = performance.now(); // expect: CR-08
export const d = setTimeout(() => {}, 1); // expect: CR-08
export const e = setInterval(() => {}, 1); // expect: CR-08
export const f = Math.random(); // expect: CR-08
export const g = crypto.randomUUID(); // expect: CR-08
export const h = globalThis.crypto.getRandomValues(new Uint8Array(1)); // expect: CR-08
export const i = nodeCrypto.randomBytes(8); // expect: CR-08
export const j = globalThis.setTimeout(() => {}, 1); // expect: CR-08
export const { random } = Math; // expect: CR-08
export const k = Date; // expect: CR-08
export const l = Math['random'](); // expect: CR-08
export const m = globalThis.Date.now(); // expect: CR-08
export const n = globalThis.Math.random(); // expect: CR-08

// Alias: Got Math, crypto, globalThis Take the random function again, as if it were a direct one.
const M = Math;
export const o = M.random(); // expect: CR-08
const C = globalThis.crypto;
export const p = C.randomUUID(); // expect: CR-08
const C2 = C;
export const q = C2.getRandomValues(new Uint8Array(1)); // expect: CR-08
const { crypto: C3 } = globalThis;
export const r = C3.randomUUID(); // expect: CR-08
const { Math: M2 } = globalThis;
export const s = M2['random'](); // expect: CR-08
const G = globalThis;
export const t = G.crypto.randomUUID(); // expect: CR-08
export const u = G.setTimeout(() => {}, 1); // expect: CR-08
export const used = [sleep, perf, randomUUID, bytes, createHash, timers];
