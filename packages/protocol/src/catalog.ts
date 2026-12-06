// Catalogue of events (01 Section 2.5): a description of each type of event EventTypeSpec;catalogues EventCatalog By type, the only ones that can be judged by a catalogue when writing.
// Press on Read upcast Raise old version to current version (01 sect. 5.3).events/Down, Core Directory coreEventCatalog Yes.events/index.ts.
// Field Path (modelText, volatile Use: Point number, at the end of the paragraph [ ] for each element of the array, for example items[].brief.
import { eventDraft, type EventDraft, type EventEnvelope, type Provenance, type Scope } from './envelope.js';
import { eventType, type EventType } from './ids.js';
import type { Checked, Field, Schema, SchemaIssue } from './schema.js';

/** Title (01 Section 2.5). 5*/
export type EventOwner = '01' | '02' | '03' | '04' | '05' | '06' | '08' | '09';
export const EVENT_OWNERS: readonly EventOwner[] = Object.freeze(['01', '02', '03', '04', '05', '06', '08', '09']);

/** The generator writes the module name (01 §2.5 at the end): sandbox Positions exec The rest of you.*/
export const PRODUCER_MODULES = [
  'journal', 'secrets', 'policy', 'exec', 'models', 'runtime', 'orchestrator', 'gateway', 'mcp', 'skills', 'avatars', 'kernel', 'service',
] as const;
export type ProducerModule = (typeof PRODUCER_MODULES)[number];

export type ScopeKey = keyof Scope;
export type CorrRule = 'required' | 'optional' | 'none';
export type BlobsRule = 'none' | 'optional' | 'required';
export type Upcast = (old: unknown) => unknown;

/** A description of the type of event (01 Section 2.5).producers Serial by document: Core Type Writing Module Name, Third Party ext.* Write the plugin (Section 14 of 02).*/
export interface EventTypeSpec<P = unknown> {
  readonly type: EventType;
  readonly v: number;                                  // Current Version
  readonly owner: EventOwner;
  readonly producers: readonly string[];
  readonly provenance: readonly Provenance[];
  readonly scope: readonly ScopeKey[];                 // Association to fill
  readonly corr: CorrRule;
  readonly payload: Schema<P>;
  readonly modelText: readonly string[];               // Which fields are they?ModelText (field path)
  readonly blobs: BlobsRule;
  readonly durable: boolean;                           // Whether producers must wait until they are laid off before they can continue (Section 6.5.01)
  readonly volatile?: readonly string[];               // Field paths that change every run, record against front shield (11 Section 5.6)
  readonly upcast?: Readonly<Record<number, Upcast>>;  // The old version data → the next version, the key is the old version number
}

/** The following are the main areas of the report: v Do not write as 1, durable Do Not As true Source not written observed (01 Default of Section 2.5, 3); modelText The rules are being applied.*/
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

/** An illustrative table of an area: the key is a type name, with a description for each key (in the case of a key)M It's the interface for the "type name data."*/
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

// - Field path -

function unwrap(schema: Schema<unknown>): Schema<unknown> {
  let current = schema;
  while (current.shape.kind === 'refine') current = current.shape.base;
  return current;
}

// (b) Co-dismantling into various writings; ModelText It's not going to be opened.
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

/** All the verification rules that can be retrieved on the path (all the fields in the joint writings); it doesn't work for empty arrays.*/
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

/** All of the data ModelText path to field, sorted to weight; keys to any object (record It's written in "Roads."*/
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

// Contents

export interface EventCatalog {
  /** Version of directory: service.started.catalogVersion It's a direct one.manifest.json Take it all.*/
  readonly version: string;
  /** All types, sort by name.*/
  readonly types: readonly EventType[];
  get(type: string): EventTypeSpec | undefined;
  /** 01 Section 2.5 "Only the catalogue" reads: the type is registered, the version is known, the data is satisfactory (upgraded and checked), the nature of the source and the creation module is within the permitted range.
   * It's all connected, and the correlation numbers match the directory with the big quotes.cause Less than serial number, large sections of the quoted content exist, source nature rewritten, key check is placed in the execution record (01 Section 6.5).*/
  checkDraft(draft: EventDraft, producer: string): Checked<EventDraft>;
  /** Raise data to current version when read (01 sect. 5.3); not registered, newer than currently, missing conversion function to undefined, extrapolate to skip and count (01 Section 7.5).*/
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
