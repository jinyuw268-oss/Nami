// 文件工具用的路径通配（fs_list、fs_search 的 glob 参数）：`**` 任意层，`*` 一段里任意个字符，`?` 一段里一个字符，`{a,b}` 二选一。
// 模式里没有 / 就按文件名在任意层匹配（`*.ts` 认得 src/a.ts）；有 / 就按相对路径从头匹配。路径一律用 / 分隔、相对被搜索的目录。

function translate(pattern: string): string {
  let out = '';
  let braces = 0;
  for (let at = 0; at < pattern.length; at += 1) {
    const char = pattern.charAt(at);
    if (char === '*') {
      if (pattern.charAt(at + 1) === '*') {
        at += 1;
        if (pattern.charAt(at + 1) === '/') { at += 1; out += '(?:.*/)?'; } else out += '.*';
      } else out += '[^/]*';
    } else if (char === '?') out += '[^/]';
    else if (char === '{') { braces += 1; out += '(?:'; }
    else if (char === '}' && braces > 0) { braces -= 1; out += ')'; }
    else if (char === ',' && braces > 0) out += '|';
    else out += char.replace(/[.+^$()|[\]\\{}]/g, '\\$&');
  }
  return out + ')'.repeat(braces);
}

export function compileGlob(pattern: string): (relativePath: string) => boolean {
  const matcher = new RegExp(`^${translate(pattern)}$`);
  if (pattern.includes('/')) return (relativePath) => matcher.test(relativePath);
  return (relativePath) => matcher.test(relativePath.slice(relativePath.lastIndexOf('/') + 1));
}
