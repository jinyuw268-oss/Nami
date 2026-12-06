// 事件目录（01 第 2.5 节）：每种事件类型一份说明 EventTypeSpec；目录 EventCatalog 按类型名取说明，做写入时校验里只看目录就能判的几条，
// 读取时按 upcast 把旧版本升到当前版本（01 第 5.3 节）。各领域的说明在 events/ 下，核心目录 coreEventCatalog 在 events/index.ts。
// 字段路径（modelText、volatile 用）：点号分段，段尾的 [] 表示数组的每个元素，如 items[].brief。
import { eventDraft, type EventDraft, type EventEnvelope, type Provenance, type Scope } from './envelope.js';
import { eventType, type EventType } from './ids.js';
import type { Checked, Field, Schema, SchemaIssue } from './schema.js';

/** 归属章（01 第 2.5 节）。 */
export type EventOwner = '01' | '02' | '03' | '04' | '05' | '06' | '08' | '09';
export const EVENT_OWNERS: readonly EventOwner[] = Object.freeze(['01', '02', '03', '04', '05', '06', '08', '09']);

/** 产生者写模块名（01 第 2.5 节末条）：sandbox 位置对应 exec，其余同名。 */
export const PRODUCER_MODULES = [
  'journal', 'secrets', 'policy', 'exec', 'models', 'runtime', 'orchestrator', 'gateway', 'mcp', 'skills', 'avatars', 'kernel', 'service',
] as const;
export type ProducerModule = (typeof PRODUCER_MODULES)[number];

export type ScopeKey = keyof Scope;
export type CorrRule = 'required' | 'optional' | 'none';
export type BlobsRule = 'none' | 'optional' | 'required';
export type Upcast = (old: unknown) => unknown;

/** 一种事件类型的说明（01 第 2.5 节）。producers 照文档是字符串：核心类型写模块名，第三方的 ext.* 写该插件（02 第 14 节）。 */
export interface EventTypeSpec<P = unknown> {
  readonly type: EventType;
  readonly v: number;                                  // 当前版本
  readonly owner: EventOwner;
  readonly producers: readonly string[];
  readonly provenance: readonly Provenance[];
  readonly scope: readonly ScopeKey[];                 // 必填的关联
  readonly corr: CorrRule;
  readonly payload: Schema<P>;
  readonly modelText: readonly string[];               // 哪些字段是 ModelText（字段路径）
  readonly blobs: BlobsRule;
  readonly durable: boolean;                           // 生产者是否必须等落盘后才能继续（01 第 6.5 节）
  readonly volatile?: readonly string[];               // 每次运行都会变的字段路径，记录比对前屏蔽（11 第 5.6 节）
  readonly upcast?: Readonly<Record<number, Upcast>>;  // 旧版本数据 → 下一个版本，键是旧版本号
}

/** 各领域写说明用：v 不写为 1，durable 不写为 true，来源性质不写为 observed（01 第 2.5、3 节的默认）；modelText 由校验规则推出。 */
export interface EventSpecInput<P> {
  readonly v?: number;
  readonly owner: EventOwner;
  readonly producers: readonly ProducerModule[];
  readonly provenance?: readonly Provenance[];
  readonly scope: readonly ScopeKey[];
  readonly corr: CorrRule;
  readonly payload: Schema<P>;
  readonly blobs: BlobsRule;
  readonly durable?: boolean;
  readonly volatile?: readonly string[];
  readonly upcast?: Readonly<Record<number, Upcast>>;
}

/** 一个领域的说明表：键是类型名，每个键都要有说明（M 是该领域“类型名 → 数据”的接口）。 */
export type EventSpecTable<M> = { readonly [K in keyof M & EventType]: EventSpecInput<M[K]> };

export function defineEvents<M>(table: EventSpecTable<M>): readonly EventTypeSpec[] {
  const specs: EventTypeSpec[] = [];
  for (const [name, input] of Object.entries<EventSpecInput<unknown>>(table)) {
    const type = eventType.check(name);
    if (!type.ok) throw new Error(`类型名不合 01 第 5.1 节：${name}`);
    const { v = 1, provenance = ['observed'], durable = true, volatile, upcast, ...rest } = input;
    const spec: EventTypeSpec = {
      ...rest, type: type.value, v, provenance: Object.freeze([...provenance]), durable,
      producers: Object.freeze([...rest.producers]), scope: Object.freeze([...rest.scope]),
      modelText: Object.freeze(modelTextPaths(rest.payload)),
      ...(volatile === undefined ? {} : { volatile: Object.freeze([...volatile]) }),
      ...(upcast === undefined ? {} : { upcast: Object.freeze({ ...upcast }) }),
    };
    specs.push(Object.freeze(spec));
  }
  return Object.freeze(specs.sort((a, b) => compare(a.type, b.type)));
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// ---- 字段路径 ----

function unwrap(schema: Schema<unknown>): Schema<unknown> {
  let current = schema;
  while (current.shape.kind === 'refine') current = current.shape.base;
  return current;
}

// 联合拆成各种写法；ModelText 本身不拆。
function alternatives(schema: Schema<unknown>): Schema<unknown>[] {
  if (schema.name === 'ModelText') return [schema];
  const inner = unwrap(schema);
  return inner.shape.kind === 'union' ? inner.shape.options.flatMap(alternatives) : [schema];
}

function fieldOf(schema: Schema<unknown>, name: string): Field | undefined {
  const shape = unwrap(schema).shape;
  return shape.kind === 'object' && Object.hasOwn(shape.fields, name) ? shape.fields[name] : undefined;
}

function itemOf(schema: Schema<unknown>): Schema<unknown> | undefined {
  const shape = unwrap(schema).shape;
  return shape.kind === 'array' ? shape.item : undefined;
}

/** 路径上能取到的全部校验规则（联合的各种写法里有这个字段的都算）；走不通给空数组。 */
export function schemasAtPath(schema: Schema<unknown>, path: string): Schema<unknown>[] {
  let current = alternatives(schema);
  for (const segment of path.split('.')) {
    const many = segment.endsWith('[]');
    const name = many ? segment.slice(0, -2) : segment;
    current = current.flatMap((s) => {
      const field = fieldOf(s, name);
      return field === undefined ? [] : alternatives(field.schema);
    });
    if (many) current = current.flatMap((s) => {
      const item = itemOf(s);
      return item === undefined ? [] : alternatives(item);
    });
  }
  return current;
}

/** 数据里全部 ModelText 字段的路径，排序去重；键任意的对象（record）里的写成 <路径>.*。 */
export function modelTextPaths(schema: Schema<unknown>): string[] {
  const found = new Set<string>();
  const visit = (s: Schema<unknown>, at: string, depth: number): void => {
    if (depth > 32) return;
    for (const option of alternatives(s)) {
      if (option.name === 'ModelText') {
        found.add(at);
        continue;
      }
      const shape = unwrap(option).shape;
      if (shape.kind === 'object') {
        for (const [key, field] of Object.entries(shape.fields)) visit(field.schema, at === '' ? key : `${at}.${key}`, depth + 1);
      } else if (shape.kind === 'array') {
        visit(shape.item, `${at}[]`, depth + 1);
      } else if (shape.kind === 'record') {
        visit(shape.value, at === '' ? '*' : `${at}.*`, depth + 1);
      }
    }
  };
  visit(schema, '', 0);
  return [...found].sort(compare);
}

// ---- 目录 ----

export interface EventCatalog {
  /** 目录版本：service.started.catalogVersion、导出的 manifest.json 都带它（01 第 3.2、9.3 节）。 */
  readonly version: string;
  /** 全部类型，按名字排序。 */
  readonly types: readonly EventType[];
  get(type: string): EventTypeSpec | undefined;
  /** 01 第 2.5 节“写入时校验”里只看目录就能判的几条：类型已登记、版本已知、数据合格（旧版本先升级再查）、来源性质与产生模块在允许范围内、
   *  必填关联齐全、关联号与大块内容引用合乎目录。cause 小于序号、引用的大块内容存在、来源性质改写、密钥检查归执行记录（01 第 6.5 节）。 */
  checkDraft(draft: EventDraft, producer: string): Checked<EventDraft>;
  /** 读取时把数据升到当前版本（01 第 5.3 节）；没登记、比当前新、缺转换函数给 undefined，推算跳过并计数（01 第 7.5 节）。 */
  upcast(event: EventEnvelope): EventEnvelope | undefined;
}

type Upcasted = { ok: true; data: unknown } | { ok: false; message: string };

function upcastData(spec: EventTypeSpec, v: number, data: unknown): Upcasted {
  if (!Number.isSafeInteger(v) || v < 1 || v > spec.v) return { ok: false, message: `版本未知：${spec.type} 当前是第 ${spec.v} 版` };
  let current = data;
  for (let version = v; version < spec.v; version += 1) {
    const step = spec.upcast?.[version];
    if (step === undefined) return { ok: false, message: `${spec.type} 第 ${version} 版没有升级函数` };
    current = step(current);
  }
  return { ok: true, data: current };
}

function ruleIssues(spec: EventTypeSpec, draft: EventDraft, producer: string): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  if (!spec.provenance.includes(draft.provenance)) issues.push({ path: 'provenance', message: `${spec.type} 的来源性质只能是 ${spec.provenance.join('、')}` });
  if (!spec.producers.includes(producer)) issues.push({ path: '', message: `产生模块 ${producer} 不在 ${spec.type} 的产生者里（${spec.producers.join('、')}）` });
  for (const key of spec.scope) {
    if (draft.scope[key] === undefined) issues.push({ path: `scope.${key}`, message: '缺少必填关联' });
  }
  if (spec.corr === 'required' && draft.corr === undefined) issues.push({ path: 'corr', message: `${spec.type} 要带关联号` });
  if (spec.corr === 'none' && draft.corr !== undefined) issues.push({ path: 'corr', message: `${spec.type} 不带关联号` });
  const blobCount = draft.blobs?.length ?? 0;
  if (spec.blobs === 'required' && blobCount === 0) issues.push({ path: 'blobs', message: `${spec.type} 要引用大块内容` });
  if (spec.blobs === 'none' && draft.blobs !== undefined) issues.push({ path: 'blobs', message: `${spec.type} 不引用大块内容` });
  return issues;
}

export function createEventCatalog(version: string, specs: readonly EventTypeSpec[]): EventCatalog {
  if (version === '') throw new Error('目录版本不能为空（01 第 9.3 节 catalogVersion）');
  const byType = new Map<string, EventTypeSpec>();
  const names: EventType[] = [];
  for (const spec of specs) {
    if (!eventType.check(spec.type).ok) throw new Error(`类型名不合 01 第 5.1 节：${spec.type}`);
    if (!Number.isSafeInteger(spec.v) || spec.v < 1) throw new Error(`${spec.type} 的版本要是正整数`);
    if (byType.has(spec.type)) throw new Error(`事件类型重复登记：${spec.type}`);
    byType.set(spec.type, spec);
    names.push(spec.type);
  }
  const types = Object.freeze(names.sort(compare));
  const get = (type: string): EventTypeSpec | undefined => byType.get(type);
  return Object.freeze({
    version,
    types,
    get,
    checkDraft(draft: EventDraft, producer: string): Checked<EventDraft> {
      const base = eventDraft.check(draft);
      if (!base.ok) return base;
      const spec = get(draft.type);
      if (spec === undefined) return { ok: false, issues: [{ path: 'type', message: '事件类型没有登记（01 第 5.2 节）' }] };
      const issues = ruleIssues(spec, draft, producer);
      const upcasted = upcastData(spec, draft.v ?? spec.v, draft.data);
      if (!upcasted.ok) issues.push({ path: 'v', message: upcasted.message });
      else {
        const data = spec.payload.check(upcasted.data, 'data');
        if (!data.ok) issues.push(...data.issues);
      }
      return issues.length > 0 ? { ok: false, issues } : { ok: true, value: draft };
    },
    upcast(event: EventEnvelope): EventEnvelope | undefined {
      const spec = get(event.type);
      if (spec === undefined) return undefined;
      if (event.v === spec.v) return event;
      const upcasted = upcastData(spec, event.v, event.data);
      return upcasted.ok ? { ...event, v: spec.v, data: upcasted.data } : undefined;
    },
  });
}
