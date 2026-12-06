// Format and reading of key mode data (10 Section 4.4 Rule 1; 11 Section 3.2 check:secrets The data is in the first line.secret-patterns.json,
// plugins/secrets It's...SecretRedactor and check:secrets It's all from here.SECRET_PATTERNS Not one more.
import data from './secret-patterns.json' with { type: 'json' };
import { array, literal, named, object, optional, refine, string, union, type Schema } from './schema.js';

/** product_token Section 4.4 SecretHit.kind Same name; only the latter two check:secrets- Yes.*/
export type SecretPatternKind = 'product_token' | 'private_key_header' | 'fake_secret';

export interface SecretPattern {
  id: string;
  kind: SecretPatternKind;
  regex: string;   // JavaScript Regular source code, unmarked.
  ref: string;     // Source: Chapter or rule number
}

function compiles(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch (error) {
    // Expected failure: the regular source is wrong.SyntaxError And all the other mistakes are thrown out.
    if (!(error instanceof SyntaxError)) throw error;
    return false;
  }
}

const secretPattern: Schema<SecretPattern> = object({
  id: string({ pattern: /^[a-z][a-z0-9-]*$/ }),
  kind: union(literal('product_token'), literal('private_key_header'), literal('fake_secret')),
  regex: refine(string({ minLength: 1 }), '能编译的 JavaScript 正则', compiles),
  ref: string({ minLength: 1 }),
});

export const secretPatternFile = named('SecretPatternFile', refine(
  object({ $comment: optional(string()), version: literal(1), patterns: array(secretPattern, { minLength: 1 }) }),
  'id 不重复',
  (file) => new Set(file.patterns.map((p) => p.id)).size === file.patterns.length,
));

function load(): readonly SecretPattern[] {
  const checked = secretPatternFile.check(data);
  if (!checked.ok) {
    throw new Error(`secret-patterns.json 不合格：${checked.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`);
  }
  return Object.freeze(checked.value.patterns.map((p) => Object.freeze({ ...p })));
}

/** Verify all the verified modes. Data files are broken because they are defective and are thrown wrong when imported (CR-06). */
export const SECRET_PATTERNS: readonly SecretPattern[] = load();
