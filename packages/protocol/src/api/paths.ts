// Path template (08 s. 6): {name} is a paragraph, {name...} is the rest (can be empty, only last).
// (a) Collapse a paragraph-by-paragraph code matching the paragraph-by-paragraph decode; client The placard.gateway All the requests, all the fake machine interfaces in the test.
import { ROUTES, urlPathOf, type RouteSpec } from './routes.js';

type Segment =
  | { readonly kind: 'literal'; readonly text: string }
  | { readonly kind: 'param'; readonly name: string }
  | { readonly kind: 'rest'; readonly name: string };

const PLACEHOLDER = /^\{([A-Za-z][A-Za-z0-9]*)(…)?\}$/;
const parsed = new Map<string, readonly Segment[]>();

// Template error is a bug in the program, discarding it CR-06).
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

/** Missing arguments, empty in a single section is the fault of the caller, and error is thrown.*/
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
    // Expected failure: Bad percentage code (%)URIError It's not a match.
    if (!(error instanceof URIError)) throw error;
    return undefined;
  }
}

/** Not Matched to undefined...parameters of a single segment cannot be empty; neither extra nor missing paragraphs match...*/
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

// HEAD Only two static ones.GET (08 Section 6.2 static.get Yes.GET, HEAD").
function accepts(spec: RouteSpec, method: string): boolean {
  return spec.method === method || (method === 'HEAD' && spec.kind === 'static');
}

/** /api Only the interface route is followed below, while the remaining path is matched only by two static tracks (/api/Do not turn back to page 08 Section 6.2).
 * When the same path is matched to a few, the field is more numerous, and the path that is not registered is more important than the one that is not named...not_found 401 or 404?gateway Based on the evidence (1.1 step 5).*/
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
