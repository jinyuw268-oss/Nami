// 1.1 Step 8 verification (08 Section 2.1, 5.2, 5.3): content type, volume, JSON, field. The shape's route is registered (protocol It's...QUERY_SHAPES,
// COMMAND_SHAPES)Hand it to the test; the only requirement not registered is JSON Object, field is submitted to the field method of attribution (08 Section 6.1).
// Query Strings client, and then remove the text.client/src/http.ts It's...prepare): Integer decimal, true/false In a single array,
// QUERY_LIST_PARAMS Only one parameter in it is also in arrays. Registers as a string, but search parameters with a value equal to the number are recognized (in the case of a single array)events.list It's...corr It's just...
// Now.corr They're all prefixes that don't hit them; change here when you want to.
import {
  COMMAND_SHAPES, errorResponse, isPlainObject, json, pairingRedeemRequest, parseJson, QUERY_LIST_PARAMS, QUERY_SHAPES, sessionExchangeRequest,
  type ErrorResponse, type JsonValue, type RouteSpec, type Schema,
} from '@product/protocol';

export const BODY_LIMITS = Object.freeze({
  defaultBytes: 256 * 1024,   // 5.3: JSON Request
  smallBytes: 4 * 1024,       // session、pairing
  secretBytes: 16 * 1024,     // PUT /secrets
});

// Two public ones.POST No, I'm not.CommandMap Lee client Use login, pair The shape of the request is different.shapes.ts.
const SHAPES = new Map<string, Schema<unknown>>([
  ['session.exchange', sessionExchangeRequest],
  ['pairing.redeem', pairingRedeemRequest],
  ...Object.entries(QUERY_SHAPES).map(([name, shape]): [string, Schema<unknown>] => [name, shape.params]),
  ...Object.entries(COMMAND_SHAPES).map(([name, shape]): [string, Schema<unknown>] => [name, shape.params]),
]);

const DECIMAL = /^(?:0|-?[1-9][0-9]*)$/;
const ANY_JSON = json();

export type Decoded = { ok: true; params: Record<string, JsonValue> } | { ok: false; error: ErrorResponse };

function bodyLimitOf(route: RouteSpec): number {
  if (route.name.startsWith('session.') || route.name.startsWith('pairing.')) return BODY_LIMITS.smallBytes;
  if (route.name === 'secret.set') return BODY_LIMITS.secretBytes;
  return BODY_LIMITS.defaultBytes;
}

function scalar(text: string): JsonValue {
  if (DECIMAL.test(text) && Number.isSafeInteger(Number(text))) return Number(text);
  if (text === 'true' || text === 'false') return text === 'true';
  return text;
}

export function decodeQuery(search: URLSearchParams, lists: readonly string[] = []): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key).map(scalar);
    out[key] = values.length === 1 && !lists.includes(key) ? (values[0] ?? null) : values;
  }
  return out;
}

function listParamsOf(name: string): readonly string[] {
  return Object.entries(QUERY_LIST_PARAMS).find(([query]) => query === name)?.[1] ?? [];
}

const invalid = (fields: { path: string; message: string }[]): Decoded => ({
  ok: false, error: errorResponse('invalid_body', '请求的字段不合格', { details: { fields: fields.map(({ path, message }) => ({ path, message })) } }),
});

function bodyOf(route: RouteSpec, contentType: string | undefined, body: Uint8Array | undefined): Decoded {
  const type = contentType?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') return { ok: false, error: errorResponse('unsupported_media_type', '写请求要是 application/json') };
  const raw = body ?? new Uint8Array();
  if (raw.length > bodyLimitOf(route)) return { ok: false, error: errorResponse('payload_too_large', '请求体超过上限') };
  const parsed = parseJson(new TextDecoder('utf-8', { fatal: false }).decode(raw), ANY_JSON);
  if (!parsed.ok) {
    const notJson = parsed.issues.some((issue) => issue.path === '');
    return notJson ? { ok: false, error: errorResponse('invalid_json', '请求体不是 JSON') } : invalid([...parsed.issues]);
  }
  const value = parsed.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return invalid([{ path: '', message: '请求体要是 JSON 对象' }]);
  return { ok: true, params: value };
}

export function decodeParams(
  route: RouteSpec, pathParams: Readonly<Record<string, string>>, query: URLSearchParams, contentType: string | undefined, body: Uint8Array | undefined,
): Decoded {
  let fields: Record<string, JsonValue> = {};
  if (route.method === 'GET') fields = decodeQuery(query, listParamsOf(route.name));
  else if (route.method !== 'DELETE') {
    const decoded = bodyOf(route, contentType, body);
    if (!decoded.ok) return decoded;
    fields = decoded.params;
  }
  const clash = Object.keys(pathParams).filter((name) => name in fields);
  if (clash.length > 0) return invalid(clash.map((path) => ({ path, message: '与路径里的参数重名' })));
  const params: Record<string, JsonValue> = { ...fields, ...pathParams };
  const shape = SHAPES.get(route.name);
  if (shape === undefined) return { ok: true, params };
  const checked = shape.check(params);
  if (!checked.ok) return invalid([...checked.issues]);
  return isPlainObject(checked.value) ? { ok: true, params } : invalid([{ path: '', message: '参数要是对象' }]);
}
