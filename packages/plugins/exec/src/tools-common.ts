// 第一层工具共用的件（06 第 3.3 节）：参数校验与给模型看的 JSON Schema 出自同一份 protocol 的 Schema（不各写一遍，不会对不上），
// 命令与文件工具的结果映射、给模型的说明。
import type { Clock, DenialRecord, ExecBoundary, FsContext, FsOpResult, JsonSchemaObject, ToolExecContext } from '@product/contracts';
import type { FileEffect, JsonValue, Schema, Seq, Shape } from '@product/protocol';

export interface ToolDeps {
  /** 05 的 boundaryFor（求值的方法由 05 在 PolicyEngine 上提供，06 第 4.2 节）；装配处接。 */
  boundaryFor(ctx: ToolExecContext): Promise<ExecBoundary>;
  /** 平台清单 desktop.agentHints：关于沙箱的几句，写进 cmd_run、cmd_start 的说明（06 第 3.3 节）。 */
  agentHints: readonly string[];
  /** 写 sandbox.denied 事件（06 第 4.4 节），返回各条的序号；写事件的是装配处（执行记录归 01）。 */
  reportDenials(ctx: ToolExecContext, records: DenialRecord[]): Promise<Seq[]>;
  clock: Clock;
}

export function fsContext(ctx: ToolExecContext, boundary: ExecBoundary): FsContext {
  return { agentId: ctx.agentId, rootTaskId: ctx.rootTaskId, toolCallId: ctx.toolCallId, workspace: ctx.workspace, boundary };
}

function shapeToJson(shape: Shape, docs: Readonly<Record<string, string>>): JsonValue {
  switch (shape.kind) {
    case 'string': return {
      type: 'string',
      ...(shape.minLength === undefined ? {} : { minLength: shape.minLength }),
      ...(shape.maxLength === undefined ? {} : { maxLength: shape.maxLength }),
    };
    case 'number': return {
      type: shape.integer ? 'integer' : 'number',
      ...(shape.min === undefined ? {} : { minimum: shape.min }),
      ...(shape.max === undefined ? {} : { maximum: shape.max }),
    };
    case 'boolean': return { type: 'boolean' };
    case 'literal': return { const: shape.value };
    case 'object': {
      const properties: Record<string, JsonValue> = {};
      const required: string[] = [];
      for (const [name, field] of Object.entries(shape.fields)) {
        const described = shapeToJson(field.schema.shape, {});
        const note = docs[name];
        properties[name] = note === undefined || typeof described !== 'object' || described === null || Array.isArray(described) ? described : { ...described, description: note };
        if (!field.optional) required.push(name);
      }
      return { type: 'object', properties, required, additionalProperties: false };
    }
    case 'array': return {
      type: 'array', items: shapeToJson(shape.item.shape, {}),
      ...(shape.minLength === undefined ? {} : { minItems: shape.minLength }),
      ...(shape.maxLength === undefined ? {} : { maxItems: shape.maxLength }),
    };
    case 'union': {
      const options = shape.options.map((option) => option.shape);
      return options.every((option) => option.kind === 'literal') ? { enum: options.map((option) => (option.kind === 'literal' ? option.value : null)) } : { anyOf: options.map((option) => shapeToJson(option, {})) };
    }
    case 'refine': return shapeToJson(shape.base.shape, docs);
    case 'record': case 'json': return { type: 'object' };
  }
}

/** 顶层是对象的 Schema 转成给模型的参数说明；docs 给顶层各字段补一句话。 */
export function jsonSchemaFor(schema: Schema<unknown>, docs: Readonly<Record<string, string>> = {}): JsonSchemaObject {
  const json = shapeToJson(schema.shape, docs);
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new RangeError('工具参数必须是对象');
  return json;
}

/** Tool.validate 的形状：合格返回解析后的参数，不合格返回 { error }（说明所有不合格的字段）。 */
export function validateWith<A>(schema: Schema<A>): (args: unknown) => A | { error: string } {
  return (args) => {
    const checked = schema.check(args);
    return checked.ok ? checked.value : { error: checked.issues.map((issue) => (issue.path === '' ? issue.message : `${issue.path}：${issue.message}`)).join('；') };
  };
}

export function text(value: string): { kind: 'text'; text: string } {
  return { kind: 'text', text: value };
}

/** 文件工具的 effects 换成 04 的 FileEffect（06 第 3.4 节“交给 04 的写法”）；写、改的文件带上摘要和大小。 */
export function effectsOf(result: Extract<FsOpResult, { ok: true }>): FileEffect[] {
  const found = result.effects;
  if (found === undefined) return [];
  const data = result.data as { sha256?: unknown; bytes?: unknown };
  const stamped = (op: 'create' | 'modify', path: string): FileEffect => ({
    op, path, ...(typeof data.sha256 === 'string' ? { sha256: data.sha256 } : {}), ...(typeof data.bytes === 'number' ? { size: data.bytes } : {}),
  });
  return [
    ...found.created.map((path) => stamped('create', path)),
    ...found.modified.map((path) => stamped('modify', path)),
    ...found.deleted.map((path): FileEffect => ({ op: 'delete', path })),
    ...(found.moved ?? []).map((move): FileEffect => ({ op: 'move', path: move.from, to: move.to })),
  ];
}
