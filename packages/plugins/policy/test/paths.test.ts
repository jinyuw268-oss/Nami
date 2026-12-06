import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boolean, object, parseJson, string } from '@product/protocol';
import { lexPosix } from '../src/pure/command/lex.js';
import { programName } from '../src/pure/command/simple.js';
import { walk } from '../src/pure/command/walk.js';
import { isAutoExecPath, isCredentialFile, isWithin, resolveWord } from '../src/pure/paths.js';

const CWD = '/w';
const HOME = '/h/a';

const NOT_FILES: ReadonlySet<string> = new Set(['heredoc', 'string', 'duplicate']);

// Each simple command removes the parameters and redirection targets of the shell and interprets them by their current directory at the time of operation, containing subhulls, composite commands, command replacements and sh -c- In there;
// cd I'm not sure I'm going to be able to do this.here-document The text and string <<< are not the target of the file
function resolved(text: string): (string | undefined)[] {
  const lexed = lexPosix(text);
  if (!lexed.ok) assert.fail(`${text} 切不开：${lexed.reason}`);
  return walk(lexed.script, CWD, HOME).visits.flatMap((v) => {
    const targets = v.redirects.filter((r) => !NOT_FILES.has(r.mode)).map((r) => r.target);
    const operands = programName(v.invocation.argv) === 'cd' ? [] : v.invocation.argv.slice(1).filter((w) => !w.text.startsWith('-'));
    return [...targets, ...operands].map((w) => resolveWord(w, v.cwd, HOME));
  });
}

test('05 第 3.5 节第 3 步：路径参数按当前目录规范化，. 和 .. 消掉，多余的斜杠去掉', () => {
  assert.deepEqual(resolved('rm a/../b ./c /x/./y//z ../../../q d/'), ['/w/b', '/w/c', '/x/y/z', '/q', '/w/d']);
});

test('变量、通配这些不确定的字和 ~user 不给路径，由归类按不确定处理', () => {
  assert.deepEqual(resolved('rm $DIR *.log ~bob "~x"'), [undefined, undefined, undefined, '/w/~x']);
});

test('Z-283：整条命令里只有一个 cd、目标写明时，后面的相对路径按它；两个 cd、目标带变量的不跟，按这次调用的当前目录', () => {
  assert.deepEqual(resolved('cd sub && rm -rf x'), ['/w/sub/x']);
  assert.deepEqual(resolved('cd ~/Desktop && rm -f r.md'), ['/h/a/Desktop/r.md']);
  assert.deepEqual(resolved('cd .. && rm x; rm y'), ['/x', '/y']);
  assert.deepEqual(resolved('cd /a && cd b && rm -rf y'), ['/w/y']);
  assert.deepEqual(resolved('cd "$DIR" && rm -rf build'), ['/w/build']);
  assert.deepEqual(resolved('cd - && rm x'), ['/w/x']);
  assert.deepEqual(resolved('(cd sub && rm a) && rm b'), ['/w/sub/a', '/w/b']);
  assert.deepEqual(resolved('if true; then cd sub; fi; rm a'), ['/w/sub/a']);
});

test('isWithin：自己和下面的都算，名字只是前缀相同的不算', () => {
  assert.equal(isWithin('/w', '/w'), true);
  assert.equal(isWithin('/w/a/b', '/w'), true);
  assert.equal(isWithin('/wx', '/w'), false);
  assert.equal(isWithin('/anything', '/'), true);
});

test('05 第 3.4 节的凭据文件模式', () => {
  for (const p of ['/w/.env', '/w/.env.local', '/w/.env.production', '/w/k/server.pem', '/w/a.key', '/w/c.p12', '/w/c.pfx', '/h/a/.ssh/id_rsa', '/h/a/.ssh/id_ed25519.pub', '/h/a/.netrc', '/h/a/.npmrc', '/h/a/.pypirc', '/h/a/.git-credentials', '/h/a/.aws/credentials']) {
    assert.equal(isCredentialFile(p), true, p);
  }
  for (const p of ['/w/.env.example', '/w/.env.sample', '/w/.env.template', '/w/env', '/w/.envrc', '/w/keys.txt', '/w/credentials', '/w/aws/credentials', '/w/README.md']) {
    assert.equal(isCredentialFile(p), false, p);
  }
});

test('05 第 3.4 节的 autoExecPaths：工作文件夹里的 .git/hooks/、.git/config、.vscode/', () => {
  for (const p of ['/w/.git/hooks/pre-commit', '/w/.git/hooks', '/w/.git/config', '/w/.vscode', '/w/.vscode/settings.json']) assert.equal(isAutoExecPath(p, '/w'), true, p);
  for (const p of ['/w/.git/configx', '/w/.git/HEAD', '/w/.git', '/x/.git/config', '/w/src/a.ts']) assert.equal(isAutoExecPath(p, '/w'), false, p);
});

test('Z-288：工作文件夹里任何一层的 .git/hooks/、.git/config 都算；.vscode/ 仍只算根上的', () => {
  for (const p of ['/w/sub/.git/config', '/w/a/b/.git/hooks/pre-push', '/w/vendor/x/.git/hooks', '/w/a/.git/configx/.git/config']) assert.equal(isAutoExecPath(p, '/w'), true, p);
  for (const p of ['/w/sub/.git/configx', '/w/sub/.git/HEAD', '/w/sub/.vscode/settings.json', '/x/sub/.git/config', '/w/.github/config']) assert.equal(isAutoExecPath(p, '/w'), false, p);
  assert.equal(isAutoExecPath('/r/.git/config', '/'), true);
});

const CorpusLine = object({ cmd: string(), expect: object({ category: string(), danger: boolean() }) });

function corpus(): { cmd: string; category: string }[] {
  const text = readFileSync(new URL('../../../../../fixtures/commands/corpus.jsonl', import.meta.url), 'utf8');
  return text.trimEnd().split('\n').map((line) => {
    const row = parseJson(line, CorpusLine);
    if (!row.ok) assert.fail(`语料行不合格式：${line}`);
    return { cmd: row.value.cmd, category: row.value.expect.category };
  });
}

test('语料：归 fs_outside 的每行都有参数落在工作文件夹外，归 fs_delete 的都没有（语料的环境：当前目录和工作文件夹是 /w）', () => {
  const rows = corpus().filter((r) => r.category === 'fs_outside' || r.category === 'fs_delete');
  assert.ok(rows.length > 30);
  for (const row of rows) {
    const outside = resolved(row.cmd).filter((p) => p !== undefined && !isWithin(p, CWD));
    assert.equal(outside.length > 0, row.category === 'fs_outside', row.cmd);
  }
});
