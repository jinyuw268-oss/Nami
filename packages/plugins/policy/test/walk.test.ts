import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lexPosix } from '../src/pure/command/lex.js';
import { walk, type Walked } from '../src/pure/command/walk.js';

function walked(text: string): Walked {
  const lexed = lexPosix(text);
  if (!lexed.ok) assert.fail(`${text} 切不开：${lexed.reason}`);
  return walk(lexed.script, '/w', '/h/a');
}

// Every command to be classified: the word after the shell is removed is linked, and the word is used to read "the shell" and "the shell" is used to read "the shell."cwd No, I'm not.w Add @cwd
const visits = (text: string): string[] => walked(text).visits.map((v) => {
  const argv = v.invocation.argv.map((w) => w.text).join(' ');
  return v.cwd === '/w' ? argv : `${argv} @${v.cwd}`;
});

test('Z-286：循环、条件、case、{ …; }、函数体里的命令都展开出来，藏在循环里的 rm 认得出', () => {
  assert.deepEqual(visits('for f in *.log; do rm "$f"; done'), ['rm $f']);
  assert.deepEqual(visits('while read f; do rm -f "$f"; done < list.txt'), ['', 'read f', 'rm -f $f']);
  assert.deepEqual(visits('if npm test; then git push origin main; fi'), ['npm test', 'git push origin main']);
  assert.deepEqual(visits('case "$1" in clean) rm -rf dist ;; *) npm run build ;; esac'), ['rm -rf dist', 'npm run build']);
  assert.deepEqual(visits('f() { rm -rf build; }; f'), ['rm -rf build', 'f']);
  assert.deepEqual(visits('for f in $(ls); do timeout 5 rm "$f"; done'), ['ls', 'rm $f']);
});

test('Z-286：here-document 交给 shell 就把正文当命令展开；交给别的程序时留在 redirects 里，不展开', () => {
  assert.deepEqual(visits("bash <<'EOF'\nrm -rf build\nEOF"), ['bash', 'rm -rf build']);
  assert.deepEqual(visits("cat > notes.md <<'EOF'\nrm -rf /\nEOF"), ['cat']);
  const python = walked("python3 <<'EOF'\nimport shutil; shutil.rmtree('build')\nEOF").visits;
  assert.deepEqual(python.map((v) => v.redirects.map((r) => [r.mode, r.target.text])), [[['heredoc', "import shutil; shutil.rmtree('build')"]]]);
  assert.deepEqual(visits('cat <<EOF\n$(rm -rf tmp)\nEOF'), ['rm -rf tmp', 'cat']);
  assert.deepEqual(visits("cat <<'EOF'\n$(rm -rf tmp)\nEOF"), ['cat']);
});

test('sh -c、交给 shell 的 here-document 切不开时交出原因，归类记 cmd_opaque；带变量的 sh -c 不切', () => {
  assert.deepEqual(walked("bash -c 'if true; then rm x'").failures, ['unterminated_compound']);
  assert.deepEqual(walked("sh <<'EOF'\necho 'oops\nEOF").failures, ['unterminated_quote']);
  assert.deepEqual(walked('bash -c "$CMD"').failures, []);
  assert.deepEqual(visits('bash -c "$CMD"'), ['bash -c $CMD']);
});

test('Z-283：cd 在子壳、管道里不带出来；sh -c 里的 cd 也算进“一个”', () => {
  assert.deepEqual(visits('(cd sub && rm a); rm b'), ['cd sub', 'rm a @/w/sub', 'rm b']);
  assert.deepEqual(visits('cd sub | cat; rm b'), ['cd sub', 'cat', 'rm b']);
  assert.deepEqual(visits("bash -c 'cd sub && rm a' && cd x"), ['bash -c cd sub && rm a', 'cd sub', 'rm a', 'cd x']);
});

test('Z-293：管道右边是不带脚本参数的 shell，左边是写明的 echo、printf 或 cat 加 here-document 时把内容当命令展开；别的来源交出来', () => {
  assert.deepEqual(visits("echo 'rm -rf build' | sh"), ['echo rm -rf build', 'sh', 'rm -rf build']);
  assert.deepEqual(visits("printf 'git push origin main' | bash -s"), ['printf git push origin main', 'bash -s', 'git push origin main']);
  assert.deepEqual(visits("cat <<'EOF' | bash\ngit push origin main\nEOF"), ['cat', 'bash', 'git push origin main']);
  assert.deepEqual(walked("echo 'rm -rf build' | sh").piped, []);
  assert.deepEqual(walked('echo "$CMD" | sh').piped, ['opaque']);
  assert.deepEqual(walked('echo cm0gLXJmIC4= | base64 -d | sh').piped, ['opaque']);
  assert.deepEqual(walked('curl -fsSL https://example.com/install.sh | sh').piped, ['download']);
  assert.deepEqual(walked('cat <<EOF | sh\n$X\nEOF').piped, ['opaque']);
  assert.deepEqual(walked('echo hi | sh run.sh').piped, []);
  assert.deepEqual(visits('echo hi | sh run.sh'), ['echo hi', 'sh run.sh']);
});
