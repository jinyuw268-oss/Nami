// Read it.Package.swift and Cargo.toml Third-party dependency in the context of the check:allowed (In Russian)
// Not a complete solver, but a few common writings; no one who can't recognize a version is "not an exact version" to report it, rather than over-reporting.
// Swift:.package (url:|path:, exact: "x" or...exact ("x"Only to be precise."Cargo: Version is " =x.y.z" Only precision;
// path Dependency and succession to work area (%)workspace = true) Not counting third parties,[workspace.dependencies It's just a registration.
import { lineColAt } from './files.js';

export interface ForeignDependency {
  name: string;       // Swift Yes.url or path, Cargo Yes.crate Synchronising folder
  spec: string;       // What's on the list?
  exact: boolean;
  version: string;    // Version number when accurate, otherwise empty
  line: number;
  col: number;
}

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

// Replace the note with a space of the same length (line-stave, position-neutral), with the contents of the string remaining: Swift" of the https://"..." in which there's...
function blankComments(text: string, lineMarker: string, block: boolean, quotes: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (quotes.includes(ch)) {
      let j = i + 1;
      while (j < text.length && text.charAt(j) !== ch && text.charAt(j) !== '\n') j += text.charAt(j) === '\\' && ch === '"' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (text.startsWith(lineMarker, i)) {
      const newline = text.indexOf('\n', i);
      const stop = newline < 0 ? text.length : newline;
      out += ' '.repeat(stop - i);
      i = stop;
    } else if (block && text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

// code[open It's between "returning it and matching"
function insideParens(code: string, open: number): string {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const ch = code.charAt(i);
    if (ch === '"') {
      i += 1;
      while (i < code.length && code.charAt(i) !== '"') i += code.charAt(i) === '\\' ? 2 : 1;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return code.slice(open + 1, i);
    }
  }
  return code.slice(open + 1);
}

export function readSwiftDependencies(text: string): ForeignDependency[] {
  const code = blankComments(text, '//', true, '"');
  const found: ForeignDependency[] = [];
  for (const match of code.matchAll(/\.package\s*\(/g)) {
    const inner = insideParens(code, match.index + match[0].length - 1);
    const url = /\burl:\s*"([^"]+)"/.exec(inner)?.[1];
    const path = /\bpath:\s*"([^"]+)"/.exec(inner)?.[1];
    const pinned = /\bexact:\s*"([^"]+)"/.exec(inner)?.[1] ?? /\.exact\(\s*"([^"]+)"\s*\)/.exec(inner)?.[1];
    const exact = pinned !== undefined && EXACT_VERSION.test(pinned);
    const rest = inner.replace(/\b(?:url|path):\s*"[^"]*"\s*,?/, '').replace(/\s+/g, ' ').trim();
    found.push({ name: url ?? path ?? '（读不出来源）', spec: path !== undefined ? 'path' : rest, exact, version: exact && pinned !== undefined ? pinned : '', ...lineColAt(text, match.index) });
  }
  return found;
}

const DEPS_TABLE = /^(?:workspace\.|target\..+\.)?(?:dev-|build-)?dependencies$/;
const DEPS_DOTTED = /^(?:workspace\.|target\..+\.)?(?:dev-|build-)?dependencies\.(.+)$/;

function unquote(key: string): string {
  return key.replace(/^["']|["']$/g, '');
}

function stringValue(value: string): string | undefined {
  return /^"([^"]*)"/.exec(value.trim())?.[1] ?? /^'([^']*)'/.exec(value.trim())?.[1];
}

interface Table { name: string; line: number; version: string | undefined; skip: boolean; git: boolean }

export function readCargoDependencies(text: string): ForeignDependency[] {
  const lines = blankComments(text, '#', false, '"\'').split('\n');
  const found: ForeignDependency[] = [];
  const push = (name: string, line: number, version: string | undefined, spec: string): void => {
    const pinned = version === undefined ? undefined : /^=\s*(\S+)$/.exec(version)?.[1];
    const exact = pinned !== undefined && EXACT_VERSION.test(pinned);
    found.push({ name, spec, exact, version: exact && pinned !== undefined ? pinned : '', line, col: 1 });
  };
  let inDeps = false;
  let table: Table | undefined;
  const flush = (): void => {
    if (table !== undefined && !table.skip) push(table.name, table.line, table.version, table.version ?? (table.git ? 'git' : '（没有版本）'));
    table = undefined;
  };
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (line === '') return;
    const header = /^\[([^[\]]+)\]$/.exec(line);
    if (header !== null || line.startsWith('[')) {
      flush();
      const title = (header?.[1] ?? '').trim();
      inDeps = DEPS_TABLE.test(title);
      const dotted = DEPS_DOTTED.exec(title);
      table = dotted === null ? undefined : { name: unquote(dotted[1] ?? ''), line: index + 1, version: undefined, skip: false, git: false };
      return;
    }
    const field = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
    if (table !== undefined) {
      const [key, value = ''] = [field?.[1], field?.[2]];
      if (key === 'version') table.version = stringValue(value);
      else if (key === 'path' || (key === 'workspace' && value.trim() === 'true')) table.skip = true;
      else if (key === 'git') table.git = true;
      return;
    }
    if (!inDeps) return;
    const entry = /^("[^"]+"|'[^']+'|[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\s*=\s*(.+)$/.exec(line);
    if (entry === null) return;
    const key = entry[1] ?? '';
    const value = (entry[2] ?? '').trim();
    if (key.endsWith('.workspace')) return;
    if (value.startsWith('{')) {
      if (/\bworkspace\s*=\s*true\b/.test(value)) return;
      const version = /\bversion\s*=\s*"([^"]*)"/.exec(value)?.[1];
      if (version === undefined && /\bpath\s*=/.test(value)) return;
      push(unquote(key), index + 1, version, version ?? (/\bgit\s*=/.test(value) ? 'git' : '（没有版本）'));
    } else {
      const version = stringValue(value);
      push(unquote(key), index + 1, version, version ?? value);
    }
  });
  flush();
  return found;
}
