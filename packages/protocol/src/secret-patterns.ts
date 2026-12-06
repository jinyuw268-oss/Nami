// 密钥模式数据的格式与读法（10 第 4.4 节规则 1；11 第 3.2 节 check:secrets 一行）。数据在 secret-patterns.json，
// plugins/secrets 的 SecretRedactor 与 check:secrets 都用这里导出的 SECRET_PATTERNS，不各写一份。
import data from './secret-patterns.json' with { type: 'json' };
import { array, literal, named, object, optional, refine, string, union, type Schema } from './schema.js';

/** product_token 与 10 第 4.4 节 SecretHit.kind 同名；后两种只给 check:secrets 用。 */
export type SecretPatternKind = 'product_token' | 'private_key_header' | 'fake_secret';

export interface SecretPattern {
  id: string;
  kind: SecretPatternKind;
  regex: string;   // JavaScript 正则的源码，不带标志
  ref: string;     // 出处：章节或规则号
}

function compiles(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch (error) {
    // 预期失败：正则源码写错了。只收 SyntaxError，别的错误照常抛出。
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

/** 校验过的全部模式。数据文件坏了是程序缺陷，导入时就抛错（CR-06）。 */
export const SECRET_PATTERNS: readonly SecretPattern[] = load();
