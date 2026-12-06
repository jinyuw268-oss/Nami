// Self-written verification combination functions (01 Section 2.5; 00 Section 8.2: not to include the verification library). A definition is given simultaneously TypeScript Type (%1)Infer) and run-time verification (check).
// check No change in value, no error: return as it is qualified, return as it is (total problem)CR-06. external data to be used here before then (CR-03).
// The question note only describes the desired and actual type, without repeating the actual value: the subject of the verification may have a key.
// shape Show structure to recognize event directory check by field path ModelText (11) Section 3.2 check:catalog).

export type Literal = string | number | boolean | null;
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface SchemaIssue {
  readonly path: string;      // Roots are '; fields 'actor.kind'; array elements 'blobs[0].hash';not key for identifiers '["]x y"]'
  readonly message: string;
}

export type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly SchemaIssue[] };

export interface Field { readonly schema: Schema<unknown>; readonly optional: boolean }

export type Shape =
  | { readonly kind: 'string'; readonly minLength?: number; readonly maxLength?: number; readonly pattern?: RegExp }
  | { readonly kind: 'number'; readonly integer: boolean; readonly min?: number; readonly max?: number }
  | { readonly kind: 'boolean' }
  | { readonly kind: 'literal'; readonly value: Literal }
  | { readonly kind: 'object'; readonly fields: Readonly<Record<string, Field>>; readonly unknownKeys: 'reject' | 'ignore' }
  | { readonly kind: 'union'; readonly options: readonly Schema<unknown>[] }
  | { readonly kind: 'array'; readonly item: Schema<unknown>; readonly minLength?: number; readonly maxLength?: number }
  | { readonly kind: 'record'; readonly key?: Schema<string>; readonly value: Schema<unknown> }
  | { readonly kind: 'json' }
  | { readonly kind: 'refine'; readonly base: Schema<unknown>; readonly rule: string };

export interface Schema<T> {
  readonly name: string;
  readonly shape: Shape;
  check(value: unknown, at?: string): Checked<T>;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

/** Just for the...object And the field: If you're not there, write it and you're qualified.*/
export interface Optional<T> { readonly optional: Schema<T> }
export type Fields = Readonly<Record<string, Schema<unknown> | Optional<unknown>>>;
type ValueOf<F> = F extends Optional<infer T> ? T : F extends Schema<infer T> ? T : never;
type OptionalKeys<F extends Fields> = { [K in keyof F]: F[K] extends Optional<unknown> ? K : never }[keyof F];
type Flatten<T> = { [K in keyof T]: T[K] };
export type ObjectOf<F extends Fields> = Flatten<
  { [K in Exclude<keyof F, OptionalKeys<F>>]: ValueOf<F[K]> } & { [K in OptionalKeys<F>]?: ValueOf<F[K]> }
>;

type Test<T> = (value: unknown, at: string, issues: SchemaIssue[]) => value is T;

function make<T>(name: string, shape: Shape, test: Test<T>): Schema<T> {
  return {
    name,
    shape,
    check(value: unknown, at = ''): Checked<T> {
      const issues: SchemaIssue[] = [];
      return test(value, at, issues) ? { ok: true, value } : { ok: false, issues };
    },
  };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return '数组';
  switch (typeof value) {
    case 'string': return '字符串';
    case 'number': return Number.isNaN(value) ? 'NaN' : Number.isFinite(value) ? '数' : '无穷大';
    case 'boolean': return '布尔值';
    case 'undefined': return 'undefined';
    case 'object': return isPlainObject(value) ? '对象' : '非普通对象';
    default: return typeof value;
  }
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function childPath(at: string, key: string | number): string {
  if (typeof key === 'number') return `${at}[${key}]`;
  if (IDENTIFIER.test(key)) return at === '' ? key : `${at}.${key}`;
  return `${at}[${JSON.stringify(key)}]`;
}

function mismatch(at: string, expected: string, value: unknown): SchemaIssue {
  return { path: at, message: `应为${expected}，实际是${describe(value)}` };
}

// The question of the child and the father.;Return sub-defeasance.
function checkInto(schema: Schema<unknown>, value: unknown, at: string, issues: SchemaIssue[]): boolean {
  const result = schema.check(value, at);
  if (!result.ok) issues.push(...result.issues);
  return result.ok;
}

function lengthIssues(at: string, length: number, min: number | undefined, max: number | undefined, issues: SchemaIssue[]): void {
  if (min !== undefined && length < min) issues.push({ path: at, message: `长度应不少于 ${min}` });
  if (max !== undefined && length > max) issues.push({ path: at, message: `长度应不超过 ${max}` });
}

export function string(options: { minLength?: number; maxLength?: number; pattern?: RegExp } = {}): Schema<string> {
  const { minLength, maxLength, pattern } = options;
  if (pattern !== undefined && (pattern.global || pattern.sticky)) {
    throw new Error(`string() 的 pattern 不能带 g 或 y 标志（它们让 test 记住上次的位置）：${pattern}`);
  }
  return make('string', { kind: 'string', ...options }, (value, at, issues): value is string => {
    if (typeof value !== 'string') {
      issues.push(mismatch(at, '字符串', value));
      return false;
    }
    const before = issues.length;
    lengthIssues(at, value.length, minLength, maxLength, issues);
    if (pattern !== undefined && !pattern.test(value)) issues.push({ path: at, message: `应匹配 ${pattern}` });
    return issues.length === before;
  });
}

function numeric(isInteger: boolean, options: { min?: number; max?: number }): Schema<number> {
  const { min, max } = options;
  return make(isInteger ? 'integer' : 'number', { kind: 'number', integer: isInteger, ...options }, (value, at, issues): value is number => {
    const fits = typeof value === 'number' && (isInteger ? Number.isSafeInteger(value) : Number.isFinite(value));
    if (!fits) {
      issues.push(mismatch(at, isInteger ? '整数' : '有限的数', value));
      return false;
    }
    const before = issues.length;
    if (min !== undefined && value < min) issues.push({ path: at, message: `应不小于 ${min}` });
    if (max !== undefined && value > max) issues.push({ path: at, message: `应不大于 ${max}` });
    return issues.length === before;
  });
}

/** Limited (%)NaN♪ Infinity ♪JSON It's not written in there.*/
export function number(options: { min?: number; max?: number } = {}): Schema<number> {
  return numeric(false, options);
}

/** Integer within safe range (%)Number.isSafeInteger). */
export function integer(options: { min?: number; max?: number } = {}): Schema<number> {
  return numeric(true, options);
}

export function boolean(): Schema<boolean> {
  return make('boolean', { kind: 'boolean' }, (value, at, issues): value is boolean => {
    if (typeof value === 'boolean') return true;
    issues.push(mismatch(at, '布尔值', value));
    return false;
  });
}

export function literal<const V extends Literal>(expected: V): Schema<V> {
  const text = JSON.stringify(expected);
  return make(text, { kind: 'literal', value: expected }, (value, at, issues): value is V => {
    if (value === expected) return true;
    issues.push(mismatch(at, ` ${text}`, value));
    return false;
  });
}

export function optional<T>(schema: Schema<T>): Optional<T> {
  return { optional: schema };
}

function isOptional(spec: Schema<unknown> | Optional<unknown>): spec is Optional<unknown> {
  return 'optional' in spec;
}

/** Normal object. Fields not known are defaulted; external service response is available unknownKeys: 'ignore'(no, keep them as they are)*/
export function object<F extends Fields>(fields: F, options: { unknownKeys?: 'reject' | 'ignore' } = {}): Schema<ObjectOf<F>> {
  const unknownKeys = options.unknownKeys ?? 'reject';
  const specs: Record<string, Field> = {};
  for (const [key, spec] of Object.entries(fields)) {
    specs[key] = isOptional(spec) ? { schema: spec.optional, optional: true } : { schema: spec, optional: false };
  }
  return make('object', { kind: 'object', fields: specs, unknownKeys }, (value, at, issues): value is ObjectOf<F> => {
    if (!isPlainObject(value)) {
      issues.push(mismatch(at, '对象', value));
      return false;
    }
    const before = issues.length;
    for (const [key, field] of Object.entries(specs)) {
      const path = childPath(at, key);
      if (Object.hasOwn(value, key)) checkInto(field.schema, value[key], path, issues);
      else if (!field.optional) issues.push({ path, message: '缺少必填字段' });
    }
    if (unknownKeys === 'reject') {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(specs, key)) issues.push({ path: childPath(at, key), message: '不认识的字段' });
      }
    }
    return issues.length === before;
  });
}

interface Tag { readonly key: string; readonly byValue: ReadonlyMap<unknown, Schema<unknown>> }

// All are objects, each with the same required word field (e.g.kind) and assigns values to this field when they differ.
function findTag(options: readonly Schema<unknown>[]): Tag | undefined {
  const first = options[0]?.shape;
  if (first?.kind !== 'object') return undefined;
  for (const key of Object.keys(first.fields)) {
    const byValue = new Map<unknown, Schema<unknown>>();
    for (const option of options) {
      const field = option.shape.kind === 'object' ? option.shape.fields[key] : undefined;
      const shape = field === undefined || field.optional ? undefined : field.schema.shape;
      if (shape?.kind !== 'literal' || byValue.has(shape.value)) break;
      byValue.set(shape.value, option);
    }
    if (byValue.size === options.length) return { key, byValue };
  }
  return undefined;
}

function anyOf(names: readonly string[], value: unknown): string {
  return `应为 ${names.join('、')} 之一，实际是${describe(value)}`;
}

/** One of several ways. When you can't distribute, you can't get up to the top and you can't get up to the top.*/
export function union<S extends readonly Schema<unknown>[]>(...options: S): Schema<Infer<S[number]>> {
  const names = options.map((option) => option.name);
  const tag = findTag(options);
  return make(names.join(' | '), { kind: 'union', options }, (value, at, issues): value is Infer<S[number]> => {
    if (tag !== undefined) {
      if (!isPlainObject(value)) {
        issues.push(mismatch(at, '对象', value));
        return false;
      }
      const path = childPath(at, tag.key);
      if (!Object.hasOwn(value, tag.key)) {
        issues.push({ path, message: '缺少必填字段' });
        return false;
      }
      const option = tag.byValue.get(value[tag.key]);
      if (option !== undefined) return checkInto(option, value, at, issues);
      issues.push({ path, message: anyOf([...tag.byValue.keys()].map((key) => JSON.stringify(key)), value[tag.key]) });
      return false;
    }
    let best: readonly SchemaIssue[] | undefined;
    for (const option of options) {
      const result = option.check(value, at);
      if (result.ok) return true;
      const deep = result.issues.some((issue) => issue.path !== at);
      if (deep && (best === undefined || result.issues.length < best.length)) best = result.issues;
    }
    if (best === undefined) issues.push({ path: at, message: anyOf(names, value) });
    else issues.push(...best);
    return false;
  });
}

/** Fixed one of several strings (value-taking table); all values are given in questions of non-conformity.*/
export function oneOf<const V extends string>(values: readonly V[]): Schema<V> {
  return union(...values.map((value) => literal(value)));
}

export function array<T>(item: Schema<T>, options: { minLength?: number; maxLength?: number } = {}): Schema<T[]> {
  const { minLength, maxLength } = options;
  return make(`${item.name}[]`, { kind: 'array', item, ...options }, (value, at, issues): value is T[] => {
    if (!Array.isArray(value)) {
      issues.push(mismatch(at, '数组', value));
      return false;
    }
    const before = issues.length;
    lengthIssues(at, value.length, minLength, maxLength, issues);
    for (let i = 0; i < value.length; i += 1) checkInto(item, value[i], childPath(at, i), issues);
    return issues.length === before;
  });
}

/** any object; given key Just check it out.*/
export function record<T>(value: Schema<T>, options: { key?: Schema<string> } = {}): Schema<Record<string, T>> {
  const keySchema = options.key;
  const shape: Shape = keySchema === undefined ? { kind: 'record', value } : { kind: 'record', key: keySchema, value };
  return make(`Record<${value.name}>`, shape, (input, at, issues): input is Record<string, T> => {
    if (!isPlainObject(input)) {
      issues.push(mismatch(at, '对象', input));
      return false;
    }
    const before = issues.length;
    for (const [key, item] of Object.entries(input)) {
      const path = childPath(at, key);
      checkInto(value, item, path, issues);
      if (keySchema !== undefined) checkInto(keySchema, key, path, issues);
    }
    return issues.length === before;
  });
}

function walkJson(value: unknown, at: string, issues: SchemaIssue[], ancestors: object[]): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return;
  const container = Array.isArray(value) || isPlainObject(value);
  if (!container) {
    issues.push(mismatch(at, '可写成 JSON 的值', value));
    return;
  }
  if (ancestors.includes(value)) {
    issues.push({ path: at, message: '有循环引用' });
    return;
  }
  ancestors.push(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) walkJson(value[i], childPath(at, i), issues, ancestors);
  } else {
    for (const [key, item] of Object.entries(value)) walkJson(item, childPath(at, key), issues, ancestors);
  }
  ancestors.pop();
}

/** Any way you can write JSON Value: Limited, normal object and array, no undefined, empty space and loop references.*/
export function json(): Schema<JsonValue> {
  return make('json', { kind: 'json' }, (value, at, issues): value is JsonValue => {
    const before = issues.length;
    walkJson(value, at, issues, []);
    return issues.length === before;
  });
}

/** Yes.base Add a rule above; the rule is reduced when it is written as a type of guard (the marking is thus drawn from)string Shrink `tsk_${string}`). */
export function refine<T, U extends T>(base: Schema<T>, rule: string, test: (value: T) => value is U): Schema<U>;
export function refine<T>(base: Schema<T>, rule: string, test: (value: T) => boolean): Schema<T>;
export function refine<T>(base: Schema<T>, rule: string, test: (value: T) => boolean): Schema<T> {
  return make(base.name, { kind: 'refine', base, rule }, (value, at, issues): value is T => {
    const result = base.check(value, at);
    if (!result.ok) {
      issues.push(...result.issues);
      return false;
    }
    if (test(result.value)) return true;
    issues.push({ path: at, message: `不符合：${rule}` });
    return false;
  });
}

/** Change name (in %1)ModelText, BlobRef All kinds of markings) and check and structure.*/
export function named<T>(name: string, schema: Schema<T>): Schema<T> {
  return { name, shape: schema.shape, check: (value, at) => schema.check(value, at) };
}
