// Minimum validation rules for sample: check:catalog Just looking.name, shape and check Are you there?
export interface S { name: string; shape: Record<string, unknown>; check(value: unknown): { ok: boolean } }

const ok = (): { ok: boolean } => ({ ok: true });

export const text: S = { name: 'string', shape: { kind: 'string' }, check: ok };

export function obj(fields: Record<string, S>): S {
  const shaped = Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, { schema, optional: false }]));
  return { name: 'object', shape: { kind: 'object', fields: shaped, unknownKeys: 'reject' }, check: ok };
}
