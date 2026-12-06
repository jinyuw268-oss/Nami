// 许可证表达式与白名单的比对（11 第 3.2 节 check:allowed）。npm 的 license 字段是 SPDX 表达式：
// 单个标识（MIT）、OR（取其一）、AND（要全部）、WITH（例外，只加许可，按它前面的标识判断）、括号；AND 比 OR 结合得紧。
// 标识不分大小写。读不懂的（空、星号、缺操作数、“SEE LICENSE IN …”）一律不放行，原文当作表外项列出来。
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

// 不放行时，outside 只列真正挡住的标识：OR 里有一边放行就什么也不挡，AND 里只列不放行的那一边。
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
    // 预期失败：表达式读不懂（空、星号、缺操作数）；按不放行报，其余错误重新抛出。
    if (error instanceof Unreadable) return { ok: false, outside: [expression] };
    throw error;
  }
}
