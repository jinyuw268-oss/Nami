// Path matching for file tool (in %2)fs_list, fs_search It's...glob Parameters:`**`Any level.`*`Any character in a paragraph,`?`A character in a single paragraph,`{a,b}`Two or one.
// No / match by filename in mode (%2)`*.ts`Yes.src/a.ts); has / is a top-up match by relative path. The path is always separated by / relative to the searchable directory.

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
