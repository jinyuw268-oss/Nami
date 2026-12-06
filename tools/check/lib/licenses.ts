// Matching of licence expression to white list (11 § 3.2)check:allowed).npm It's...license Field is SPDX Expression:
// Single identifier (%1)MIT), OR (Take I), AND (All of it)WITH (Exception, permission only, as determined by the markings in front of it), brackets; AND- Yeah.OR It's a tight combination.
// Marks are not case-sensitive.SEE LICENSE IN"...) never let go, in the original form, as an extra-curricular item.
export interface LicenseVerdict { ok: boolean; outside: string[] }

type Tree = { op: 'id'; id: string } | { op: 'and' | 'or'; left: Tree; right: Tree };
const ID = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/;

class Unreadable extends Error {}

function parse(expression: string): Tree {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const peek = (): string | undefined => tokens[at];
  const isWord = (token: string | undefined, name: string): boolean => token?.toUpperCase() === name;
  const identifier = (): string => {
    const token = tokens[at++];
    if (token === undefined || isWord(token, 'AND') || isWord(token, 'OR') || isWord(token, 'WITH') || !ID.test(token)) throw new Unreadable('缺许可证标识');
    return token;
  };
  const factor = (): Tree => {
    if (peek() === '(') {
      at += 1;
      const inner = or();
      if (tokens[at++] !== ')') throw new Unreadable('括号没配上');
      return inner;
    }
    const id = identifier();
    if (isWord(peek(), 'WITH')) {
      at += 1;
      identifier();
    }
    return { op: 'id', id };
  };
  const and = (): Tree => {
    let left = factor();
    while (isWord(peek(), 'AND')) {
      at += 1;
      left = { op: 'and', left, right: factor() };
    }
    return left;
  };
  const or = (): Tree => {
    let left = and();
    while (isWord(peek(), 'OR')) {
      at += 1;
      left = { op: 'or', left, right: and() };
    }
    return left;
  };
  const tree = or();
  if (at < tokens.length) throw new Unreadable('后面还有多余的内容');
  return tree;
}

// The blogger says: outside The only real blocking mark is: OR The government has been able to do something about it.AND It's just the one that won't let go.
function evaluate(tree: Tree, allowed: ReadonlySet<string>): LicenseVerdict {
  if (tree.op === 'id') {
    const ok = [...allowed].some((entry) => entry.toLowerCase() === tree.id.toLowerCase());
    return { ok, outside: ok ? [] : [tree.id] };
  }
  const left = evaluate(tree.left, allowed);
  const right = evaluate(tree.right, allowed);
  const ok = tree.op === 'and' ? left.ok && right.ok : left.ok || right.ok;
  return { ok, outside: ok ? [] : [...left.outside, ...right.outside] };
}

export function checkLicense(expression: string, allowed: ReadonlySet<string>): LicenseVerdict {
  try {
    const verdict = evaluate(parse(expression), allowed);
    return { ok: verdict.ok, outside: [...new Set(verdict.outside)] };
  } catch (error) {
    // Expected failure: expression is not readable (space, asterisk, missing operation); press release and the rest is re-screw.
    if (error instanceof Unreadable) return { ok: false, outside: [expression] };
    throw error;
  }
}
