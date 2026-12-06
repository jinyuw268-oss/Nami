// 路径模板（08 第 6 节的写法）：{名字} 是一段，{名字…} 是余下的全部（可以为空，只能在最后）。
// 拼装逐段编码，匹配逐段解码；client 拼请求、gateway 分派请求、测试里的假本机接口都用这一份。
import { ROUTES, urlPathOf, type RouteSpec } from './routes.js';

type Segment =
  | { readonly kind: 'literal'; readonly text: string }
  | { readonly kind: 'param'; readonly name: string }
  | { readonly kind: 'rest'; readonly name: string };

const PLACEHOLDER = /^\{([A-Za-z][A-Za-z0-9]*)(…)?\}$/;
const parsed = new Map<string, readonly Segment[]>();

// 模板写错是程序缺陷，抛错（CR-06）。
function segmentsOf(template: string): readonly Segment[] {
  const cached = parsed.get(template);
  if (cached !== undefined) return cached;
  if (!template.startsWith('/')) throw new Error(`路径模板要以 / 开头：${template}`);
  const parts = template.slice(1).split('/');
  const segments = parts.map((part, i): Segment => {
    if (!part.includes('{') && !part.includes('}')) return { kind: 'literal', text: part };
    const match = PLACEHOLDER.exec(part);
    const name = match?.[1];
    if (match === null || name === undefined) throw new Error(`路径模板里的名字写法不对：${template}`);
    if (match[2] === undefined) return { kind: 'param', name };
    if (i !== parts.length - 1) throw new Error(`路径模板里 {名字…} 只能在最后：${template}`);
    return { kind: 'rest', name };
  });
  parsed.set(template, segments);
  return segments;
}

export function pathParamNames(template: string): string[] {
  return segmentsOf(template).flatMap((segment) => (segment.kind === 'literal' ? [] : [segment.name]));
}

/** 缺参数、单段的参数为空是调用方的缺陷，抛错。 */
export function buildPath(template: string, params: Readonly<Record<string, string>>): string {
  const parts = segmentsOf(template).map((segment) => {
    if (segment.kind === 'literal') return segment.text;
    const value = params[segment.name];
    if (value === undefined || (segment.kind === 'param' && value === '')) throw new Error(`拼路径缺参数 ${segment.name}：${template}`);
    return segment.kind === 'rest' ? value.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(value);
  });
  return `/${parts.join('/')}`;
}

function decode(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch (error) {
    // 预期失败：坏的百分号编码（URIError），当作不匹配。
    if (!(error instanceof URIError)) throw error;
    return undefined;
  }
}

/** 不匹配给 undefined。单段的参数不能为空；多出或缺少的段都不匹配。 */
export function matchPath(template: string, pathname: string): Record<string, string> | undefined {
  if (!pathname.startsWith('/')) return undefined;
  const segments = segmentsOf(template);
  const parts = pathname.slice(1).split('/');
  const params: Record<string, string> = {};
  for (const [i, segment] of segments.entries()) {
    if (segment.kind === 'rest') {
      const decoded: string[] = [];
      for (const part of parts.slice(i)) {
        const value = decode(part);
        if (value === undefined) return undefined;
        decoded.push(value);
      }
      params[segment.name] = decoded.join('/');
      return params;
    }
    const part = parts[i];
    if (part === undefined) return undefined;
    if (segment.kind === 'literal') {
      if (part !== segment.text) return undefined;
      continue;
    }
    const value = part === '' ? undefined : decode(part);
    if (value === undefined) return undefined;
    params[segment.name] = value;
  }
  return parts.length === segments.length ? params : undefined;
}

export type RouteMatch =
  | { readonly kind: 'found'; readonly route: RouteSpec; readonly params: Record<string, string> }
  | { readonly kind: 'method_not_allowed'; readonly allow: readonly string[] }
  | { readonly kind: 'not_found' };

const NOT_FOUND: RouteMatch = Object.freeze({ kind: 'not_found' });

function literals(spec: RouteSpec): number {
  return segmentsOf(urlPathOf(spec)).filter((segment) => segment.kind === 'literal').length;
}

function hasRest(spec: RouteSpec): boolean {
  return segmentsOf(urlPathOf(spec)).some((segment) => segment.kind === 'rest');
}

// HEAD 只对静态的两条当 GET（08 第 6.2 节 static.get 是“GET、HEAD”）。
function accepts(spec: RouteSpec, method: string): boolean {
  return spec.method === method || (method === 'HEAD' && spec.kind === 'static');
}

/** /api 下只按接口路由匹配，其余路径只按静态的两条匹配（/api/ 下不回退到页面，08 第 6.2 节）。
 *  同一条路径对得上几条时，字面段多的优先，再优先没有 {名字…} 的。没登记的路径给 not_found，401 还是 404 由 gateway 按凭据定（1.1 第 5 步）。 */
export function matchRoute(method: string, pathname: string): RouteMatch {
  const inApi = pathname === '/api' || pathname.startsWith('/api/');
  const candidates: { spec: RouteSpec; params: Record<string, string> }[] = [];
  for (const spec of ROUTES) {
    if ((spec.kind === 'static') === inApi) continue;
    const params = matchPath(urlPathOf(spec), pathname);
    if (params !== undefined) candidates.push({ spec, params });
  }
  if (candidates.length === 0) return NOT_FOUND;
  const best = candidates
    .filter((candidate) => accepts(candidate.spec, method))
    .sort((a, b) => literals(b.spec) - literals(a.spec) || Number(hasRest(a.spec)) - Number(hasRest(b.spec)))[0];
  if (best !== undefined) return { kind: 'found', route: best.spec, params: best.params };
  const allow = new Set(candidates.flatMap((candidate) => (candidate.spec.kind === 'static' ? [candidate.spec.method, 'HEAD'] : [candidate.spec.method])));
  return { kind: 'method_not_allowed', allow: [...allow].sort() };
}
