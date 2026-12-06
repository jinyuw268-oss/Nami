// fakeProductToken (: receiving and inspection and safety probes require "a false token in this product format"ST-1.8: ses_When adding 43 characters) create it without writing the token in the file
// "Write death will be check:secrets The prefix and length of the prefix is as real as the token.secret-patterns.json; randomly derived in part from fixed seeds,
// The same test file is run in the same string each time, and the same process is different. The token is only used in memory, so do not print in the log.
import { SeededRandom } from '../core/seeded.js';

export type ProductTokenKind = 'ses' | 'lgc' | 'dvt';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const TAIL_LENGTH = 43;
const random = new SeededRandom(0x70c3);

export function fakeProductToken(kind: ProductTokenKind = 'ses'): string {
  let tail = '';
  for (let i = 0; i < TAIL_LENGTH; i += 1) tail += ALPHABET.charAt(Math.floor(random.next() * ALPHABET.length));
  return `${kind}_${tail}`;
}
