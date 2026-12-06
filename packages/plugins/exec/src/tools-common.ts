// The first tier of tools shared (06 Section 3.3): Parameter verification and modeling JSON Schema From the same one.protocol It's...Schema"Not to write it all, not to be misappropriated."
// The results of the command and file tools are map to describe the model.
import type { Clock, DenialRecord, ExecBoundary, FsContext, FsOpResult, JsonSchemaObject, ToolExecContext } from '@product/contracts';
import type { FileEffect, JsonValue, Schema, Seq, Shape } from '@product/protocol';

export interface ToolDeps {
  /** 05 boundaryFor (The method for seeking value is 05 in PolicyEngine* Reissued for technical reasons.*/
  boundaryFor(ctx: ToolExecContext): Promise<ExecBoundary>;
  /** List of platforms desktop.agentHints: A few words about the sandbox, written in cmd_run, cmd_start Note (06 Section 3.3 )*/
  agentHints: readonly string[];
  /** Write sandbox.denied Event (Section 4.4 06) returns the serial number of the articles; the event is written in assembly (execution record 01).*/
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

/** Top level is object.Schema (a) Description of the parameters to be converted to the model; docs Add a sentence to the top field.*/
export function jsonSchemaFor(schema: Schema<unknown>, docs: Readonly<Record<string, string>> = {}): JsonSchemaObject {
  const json = shapeToJson(schema.shape, docs);
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new RangeError('工具参数必须是对象');
  return json;
}

/** Tool.validate Shape: Eligible to return parsed parameters, ineligible to return {error} (states all unsatisfactory fields)*/
export function validateWith<A>(schema: Schema<A>): (args: unknown) => A | { error: string } {
  return (args) => {
    const checked = schema.check(args);
    return checked.ok ? checked.value : { error: checked.issues.map((issue) => (issue.path === '' ? issue.message : `${issue.path}：${issue.message}`)).join('；') };
  };
}

export function text(value: string): { kind: 'text'; text: string } {
  return { kind: 'text', text: value };
}

/** File Tool effects Replaced with 04 FileEffect Section 3.4 "Description to 04"; written, modified documents with summaries and sizes.*/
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
