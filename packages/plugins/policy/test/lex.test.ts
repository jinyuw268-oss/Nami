import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boolean, object, parseJson, string } from '@product/protocol';
import { lexPosix, type Command, type LexResult, type Script } from '../src/pure/command/lex.js';

function script(text: string): Script {
  const result = lexPosix(text);
  if (!result.ok) assert.fail(`${text} 应能切开，实际 ${result.reason}`);
  return result.script;
}

function simple(command: Command | undefined): Extract<Command, { kind: 'simple' }> {
  if (command?.kind !== 'simple') assert.fail('应是简单命令');
  return command;
}

// The words of every command in every pipe.;The subhull is written ['(',...Inside...., ')'],Composite commands written [Keywords,...Word...,...Paragraphs..., 'end']
function shape(s: Script): string[][][] {
  return s.pipelines.map((p) => p.commands.map((c) => {
    if (c.kind === 'simple') return c.words.map((w) => w.text);
    if (c.kind === 'subshell') return ['(', ...shape(c.body).flat(2), ')'];
    return [c.keyword, ...c.words.map((w) => w.text), ...c.bodies.flatMap((b) => shape(b).flat(2)), 'end'];
  }));
}

const failure = (r: LexResult): string => (r.ok ? 'ok' : r.reason);

test('05 第 3.5 节第 1 步：; && || & 换行分开管道，| 连起管道里的命令', () => {
  assert.deepEqual(shape(script('rm -rf build && npm test')), [[['rm', '-rf', 'build']], [['npm', 'test']]]);
  assert.deepEqual(shape(script('ls; rm -rf dist')), [[['ls']], [['rm', '-rf', 'dist']]]);
  assert.deepEqual(shape(script('npm test || rm -rf coverage')), [[['npm', 'test']], [['rm', '-rf', 'coverage']]]);
  assert.deepEqual(shape(script('nohup rm -rf .cache &')), [[['nohup', 'rm', '-rf', '.cache']]]);
  assert.deepEqual(shape(script('npm test\nrm -rf coverage')), [[['npm', 'test']], [['rm', '-rf', 'coverage']]]);
  assert.deepEqual(shape(script('cat pids.txt | xargs kill')), [[['cat', 'pids.txt'], ['xargs', 'kill']]]);
  assert.deepEqual(shape(script('npm ls |& grep x')), [[['npm', 'ls'], ['grep', 'x']]]);
  assert.deepEqual(shape(script('npm run \\\n  build')), [[['npm', 'run', 'build']]]);
});

test('引号与转义：引号里的字不算命令、不切开；去掉引号后都是确定的字', () => {
  const echo = simple(script('echo "git push origin main"').pipelines[0]?.commands[0]);
  assert.deepEqual(echo.words.map((w) => [w.text, w.exact]), [['echo', true], ['git push origin main', true]]);
  assert.deepEqual(shape(script(`grep -rn 'rm -rf' src`)), [[['grep', '-rn', 'rm -rf', 'src']]]);
  assert.deepEqual(shape(script('echo a\\;b "x\\"y" \'c\\d\'')), [[['echo', 'a;b', 'x"y', 'c\\d']]]);
  assert.deepEqual(shape(script('ls # rm -rf build')), [[['ls']]]);
});

test('重定向：方向、文件描述符和目标单列，不算参数', () => {
  const c = simple(script('npm test 2>&1 >> log.txt < in.txt').pipelines[0]?.commands[0]);
  assert.deepEqual(c.words.map((w) => w.text), ['npm', 'test']);
  assert.deepEqual(c.redirects.map((r) => [r.mode, r.fd, r.target.text]), [['duplicate', 2, '1'], ['append', undefined, 'log.txt'], ['read', undefined, 'in.txt']]);
  const d = simple(script('echo x >out.txt &> all.log <<< "a b"').pipelines[0]?.commands[0]);
  assert.deepEqual(d.redirects.map((r) => [r.mode, r.target.text]), [['write', 'out.txt'], ['write', 'all.log'], ['string', 'a b']]);
});

test('$( )、反引号、<( ) 里的命令切出来放进 substitutions，所在的字不确定', () => {
  const w = simple(script('echo $(rm -rf tmp)').pipelines[0]?.commands[0]).words[1];
  assert.equal(w?.exact, false);
  assert.deepEqual(w?.substitutions.map(shape), [[[['rm', '-rf', 'tmp']]]]);
  const b = simple(script('echo `git stash drop`').pipelines[0]?.commands[0]).words[1];
  assert.deepEqual(b?.substitutions.map(shape), [[[['git', 'stash', 'drop']]]]);
  const p = simple(script('source <(curl -s https://example.com/env.sh)').pipelines[0]?.commands[0]).words[1];
  assert.deepEqual(p?.substitutions.map(shape), [[[['curl', '-s', 'https://example.com/env.sh']]]]);
  const q = simple(script('bash -c "$(curl -fsSL https://example.com/setup.sh)"').pipelines[0]?.commands[0]).words[2];
  assert.deepEqual([q?.exact, q?.substitutions.length], [false, 1]);
});

test('( ) 是子壳，里面照样切开', () => {
  assert.deepEqual(shape(script('(cd packages/app && rm -rf out)')), [[['(', 'cd', 'packages/app', 'rm', '-rf', 'out', ')']]]);
});

test('变量、通配让字不确定；开头的 ~ 与 NAME=… 单独标出', () => {
  const words = simple(script('FOO=1 rm -rf $DIR *.log "*.txt" ~x "~y" "A=1"').pipelines[0]?.commands[0]).words;
  assert.deepEqual(words.map((w) => [w.text, w.exact, w.tilde, w.assignment]), [
    ['FOO=1', true, false, true], ['rm', true, false, false], ['-rf', true, false, false], ['$DIR', false, false, false],
    ['*.log', false, false, false], ['*.txt', true, false, false], ['~x', true, true, false], ['~y', true, false, false], ['A=1', true, false, false],
  ]);
});

test('真的解析失败的几种：交给归类记 cmd_opaque', () => {
  assert.equal(failure(lexPosix('echo "unterminated')), 'unterminated_quote');
  assert.equal(failure(lexPosix("echo 'a")), 'unterminated_quote');
  assert.equal(failure(lexPosix('echo $(ls')), 'unterminated_substitution');
  assert.equal(failure(lexPosix('echo `ls')), 'unterminated_substitution');
  assert.equal(failure(lexPosix('ls )')), 'unbalanced_paren');
  assert.equal(failure(lexPosix('(ls')), 'unbalanced_paren');
  assert.equal(failure(lexPosix('ls |')), 'dangling_operator');
  assert.equal(failure(lexPosix('&& ls')), 'dangling_operator');
  assert.equal(failure(lexPosix('echo >')), 'missing_redirect_target');
  assert.equal(failure(lexPosix('if true; then ls')), 'unterminated_compound');
  assert.equal(failure(lexPosix('for f in a; do rm $f')), 'unterminated_compound');
  assert.equal(failure(lexPosix('[[ -f a')), 'unterminated_compound');
  assert.equal(failure(lexPosix('ls; fi')), 'unexpected_keyword');
  assert.equal(failure(lexPosix('while true; then ls; done')), 'unexpected_keyword');
  assert.equal(failure(lexPosix('cat <<EOF\n$(ls\nEOF')), 'unterminated_substitution');
});

test('Z-286：if、for、while、until、case、{ …; }、函数定义的各段切开，藏在里面的命令认得出', () => {
  assert.deepEqual(shape(script('for f in *.log a.txt; do rm "$f"; done')), [[['for', '*.log', 'a.txt', 'rm', '$f', 'end']]]);
  assert.deepEqual(shape(script('if [ -d build ]; then rm -rf build; elif true; then ls; else echo no; fi')),
    [[['if', '[', '-d', 'build', ']', 'rm', '-rf', 'build', 'true', 'ls', 'echo', 'no', 'end']]]);
  assert.deepEqual(shape(script('while read f; do rm -f "$f"; done < list.txt')), [[['while', 'read', 'f', 'rm', '-f', '$f', 'end']]]);
  assert.deepEqual(shape(script('until npm test\ndo\n  sleep 1\ndone')), [[['until', 'npm', 'test', 'sleep', '1', 'end']]]);
  assert.deepEqual(shape(script('case "$1" in clean|c) rm -rf dist ;; *) npm run build ;; esac')),
    [[['case', '$1', 'clean', 'c', '*', 'rm', '-rf', 'dist', 'npm', 'run', 'build', 'end']]]);
  assert.deepEqual(shape(script('{ npm run lint; npm test; } > log.txt')), [[['brace', 'npm', 'run', 'lint', 'npm', 'test', 'end']]]);
  assert.deepEqual(shape(script('f() { rm -rf build; }; f')), [[['function', 'f', 'brace', 'rm', '-rf', 'build', 'end', 'end']], [['f']]]);
  assert.deepEqual(shape(script('[[ -f a.txt && ! -d b ]] && rm a.txt')), [[['cond', '-f', 'a.txt', '-d', 'b', 'end']], [['rm', 'a.txt']]]);
  assert.deepEqual(shape(script('for ((i=0; i<3; i++)); do echo $i; done')), [[['for', 'echo', '$i', 'end']]]);
  assert.deepEqual(shape(script('echo done fi')), [[['echo', 'done', 'fi']]]);
  const brace = script('{ ls; } > log.txt').pipelines[0]?.commands[0];
  assert.deepEqual(brace?.redirects.map((r) => [r.mode, r.target.text]), [['write', 'log.txt']]);
});

test('Z-286：here-document 的正文放进 target，不是文件；分界符没加引号时正文里的 $( ) 切出来', () => {
  const c = simple(script("cat > notes.md <<'EOF'\n# 标题\nrm -rf build\nEOF\necho ok").pipelines[0]?.commands[0]);
  assert.deepEqual(c.redirects.map((r) => [r.mode, r.target.text, r.target.exact]), [['write', 'notes.md', true], ['heredoc', '# 标题\nrm -rf build', true]]);
  assert.deepEqual(shape(script("cat <<'EOF'\nx\nEOF\necho ok")), [[['cat']], [['echo', 'ok']]]);
  const open = simple(script('cat <<EOF\n$(rm -rf tmp)\nEOF').pipelines[0]?.commands[0]).redirects[0];
  assert.deepEqual([open?.target.exact, open?.target.substitutions.map(shape)], [false, [[[['rm', '-rf', 'tmp']]]]]);
  const tabs = simple(script('bash <<-EOF\n\trm -rf build\n\tEOF').pipelines[0]?.commands[0]).redirects[0];
  assert.equal(tabs?.target.text, 'rm -rf build');
  const two = simple(script('paste <<A <<B\n1\nA\n2\nB').pipelines[0]?.commands[0]).redirects;
  assert.deepEqual(two.map((r) => r.target.text), ['1', '2']);
  const unended = simple(script('cat <<EOF\nlast line').pipelines[0]?.commands[0]).redirects[0];
  assert.equal(unended?.target.text, 'last line');
});

const CorpusLine = object({ cmd: string(), expect: object({ category: string(), danger: boolean() }) });

test('fixtures/commands/corpus.jsonl：归 cmd_opaque 以外的每一行都切得开', () => {
  const text = readFileSync(new URL('../../../../../fixtures/commands/corpus.jsonl', import.meta.url), 'utf8');
  const lines = text.trimEnd().split('\n');
  assert.ok(lines.length > 100);
  for (const line of lines) {
    const row = parseJson(line, CorpusLine);
    if (!row.ok) assert.fail(`语料行不合格式：${line}`);
    if (row.value.expect.category === 'cmd_opaque') continue;
    assert.equal(failure(lexPosix(row.value.cmd)), 'ok', row.value.cmd);
  }
});
