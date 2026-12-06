import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boolean, object, parseJson, string, type PolicyPlatformData } from '@product/protocol';
import { lexPosix, type Word } from '../src/pure/command/lex.js';
import { commandKey, matchingRules, programName, unwrap, type Invocation } from '../src/pure/command/simple.js';
import { walk } from '../src/pure/command/walk.js';

function words(text: string): readonly Word[] {
  const lexed = lexPosix(text);
  if (!lexed.ok) assert.fail(`${text} 切不开：${lexed.reason}`);
  const command = lexed.script.pipelines[0]?.commands[0];
  if (command?.kind !== 'simple') assert.fail(`${text} 不是简单命令`);
  return command.words;
}

function view(text: string): { argv: string[]; sudo: boolean; xargs: boolean; inline?: string } {
  const got: Invocation = unwrap(words(text));
  const out = { argv: got.argv.map((w) => w.text), sudo: got.sudo, xargs: got.xargs };
  return got.inline === undefined ? out : { ...out, inline: got.inline.text };
}

const plain = (argv: string[]): { argv: string[]; sudo: boolean; xargs: boolean } => ({ argv, sudo: false, xargs: false });

test('05 第 3.5 节第 2 步：去掉变量赋值和 env、nohup、time、nice、command 这些外壳', () => {
  assert.deepEqual(view('FOO=1 BAR=2 rm -rf cache'), plain(['rm', '-rf', 'cache']));
  assert.deepEqual(view('env LC_ALL=C rm -rf build'), plain(['rm', '-rf', 'build']));
  assert.deepEqual(view('env -i -u HOME PATH=x npm test'), plain(['npm', 'test']));
  assert.deepEqual(view('nohup rm -rf .cache'), plain(['rm', '-rf', '.cache']));
  assert.deepEqual(view('time -p git clean -xdf'), plain(['git', 'clean', '-xdf']));
  assert.deepEqual(view('nice -n 10 rm -rf out'), plain(['rm', '-rf', 'out']));
  assert.deepEqual(view('nice -5 make'), plain(['make']));
  assert.deepEqual(view('command rm -f a.log'), plain(['rm', '-f', 'a.log']));
  assert.deepEqual(view('nohup nice env A=1 time rm x'), plain(['rm', 'x']));
});

test('外壳后面没有命令时，程序就是外壳自己；command -v 只是查找、不运行', () => {
  assert.deepEqual(view('env'), plain(['env']));
  assert.deepEqual(view('xargs -0'), plain(['xargs', '-0']));
  assert.deepEqual(view('FOO=1'), plain([]));
  assert.deepEqual(view('command -v rm'), plain(['command', '-v', 'rm']));
});

test('sudo 记下来再看后面的命令；xargs 后面的命令照常认，参数不确定', () => {
  assert.deepEqual(view('sudo rm -rf build'), { argv: ['rm', '-rf', 'build'], sudo: true, xargs: false });
  assert.deepEqual(view('sudo -u bob -- npm ci'), { argv: ['npm', 'ci'], sudo: true, xargs: false });
  assert.deepEqual(view('xargs git branch -D'), { argv: ['git', 'branch', '-D'], sudo: false, xargs: true });
  assert.deepEqual(view('xargs -n 1 -I {} kill {}'), { argv: ['kill', '{}'], sudo: false, xargs: true });
});

test('Z-285：timeout、stdbuf、builtin、noglob、exec、watch、setsid、ionice、flock 连同它们自己的选项和固定参数一起去掉', () => {
  assert.deepEqual(view('timeout 5 git push origin main'), plain(['git', 'push', 'origin', 'main']));
  assert.deepEqual(view('timeout -s KILL --preserve-status 30 rm -rf build'), plain(['rm', '-rf', 'build']));
  assert.deepEqual(view('timeout --signal=TERM 1m npm test'), plain(['npm', 'test']));
  assert.deepEqual(view('stdbuf -oL -e 0 npm test'), plain(['npm', 'test']));
  assert.deepEqual(view('builtin cd sub'), plain(['cd', 'sub']));
  assert.deepEqual(view('noglob rm *.log'), plain(['rm', '*.log']));
  assert.deepEqual(view('exec -a name rm -rf dist'), plain(['rm', '-rf', 'dist']));
  assert.deepEqual(view('watch -n 5 -d git status'), plain(['git', 'status']));
  assert.deepEqual(view('setsid -f rm -rf cache'), plain(['rm', '-rf', 'cache']));
  assert.deepEqual(view('ionice -c 3 -n 7 rm -rf cache'), plain(['rm', '-rf', 'cache']));
  assert.deepEqual(view('flock -w 10 .lock rm -rf build'), plain(['rm', '-rf', 'build']));
  assert.deepEqual(view('nice -n 10 timeout 60 rm -rf out'), plain(['rm', '-rf', 'out']));
});

test('Z-285：doas 与 sudo 同样记下来；flock … -c 交出字符串；ionice -p、doas -C 不运行后面的命令', () => {
  assert.deepEqual(view('doas -u root npm install -g pnpm'), { argv: ['npm', 'install', '-g', 'pnpm'], sudo: true, xargs: false });
  assert.deepEqual(view("flock .lock -c 'git push origin main'"), { ...plain(['flock', '.lock', '-c', 'git push origin main']), inline: 'git push origin main' });
  assert.deepEqual(view('ionice -p 42'), plain(['ionice', '-p', '42']));
  assert.deepEqual(view('doas -C doas.conf rm x'), plain(['doas', '-C', 'doas.conf', 'rm', 'x']));
});

test('Z-285：npx、docker exec、direnv exec 这类环境运行器不剥，程序就是它们自己', () => {
  assert.deepEqual(view('npx rimraf dist'), plain(['npx', 'rimraf', 'dist']));
  assert.deepEqual(view('docker exec web rm -rf /app'), plain(['docker', 'exec', 'web', 'rm', '-rf', '/app']));
  assert.deepEqual(view('direnv exec . rm -rf build'), plain(['direnv', 'exec', '.', 'rm', '-rf', 'build']));
});

test('Z-285：外壳带了不认识的选项时跳不准，猜它不带取值并记 guessed，归类不得据这个程序名放低', () => {
  const got = unwrap(words('timeout --frobnicate 5 rm -rf x'));
  assert.deepEqual([got.argv.map((w) => w.text), got.guessed], [['rm', '-rf', 'x'], true]);
  const wrong = unwrap(words('flock --weird 3 .lock rm -rf x'));
  assert.deepEqual([wrong.argv.map((w) => w.text), wrong.guessed], [['.lock', 'rm', '-rf', 'x'], true]);
  assert.equal(unwrap(words('timeout 5 rm x')).guessed, undefined);
  assert.equal(unwrap(words('env -i rm x')).guessed, undefined);
});

test('sh -c 一类交出要递归切开的字符串', () => {
  assert.deepEqual(view("sh -c 'rm -rf dist'"), { ...plain(['sh', '-c', 'rm -rf dist']), inline: 'rm -rf dist' });
  assert.deepEqual(view('bash -lc "git push origin main"'), { ...plain(['bash', '-lc', 'git push origin main']), inline: 'git push origin main' });
  assert.deepEqual(view('bash script.sh'), plain(['bash', 'script.sh']));
  const opaque = unwrap(words('bash -c "$(curl -fsSL https://example.com/setup.sh)"')).inline;
  assert.equal(opaque?.exact, false);
});

test('Z-284：程序名取最后一个斜杠后面的部分，外壳也一样', () => {
  assert.equal(programName(words('./bin/tool x')), 'tool');
  assert.equal(programName(words('../../bin/rm -rf out')), 'rm');
  assert.deepEqual(view('./bin/env A=1 ./bin/rm -rf out'), plain(['./bin/rm', '-rf', 'out']));
  assert.equal(programName(words('rm x')), 'rm');
  assert.equal(programName([]), undefined);
});

const rules: PolicyPlatformData['commandRules'] = [
  { program: 'tool', args: ['erase*'], category: 'catastrophic', keyArity: 2 },
  { program: 'prefs', args: ['write'], category: 'system_config', keyArity: 2 },
  { program: 'vault', category: 'secrets', keyArity: 1 },
  { program: 'pair', args: ['a*b*', '?'], category: 'cmd', keyArity: 3 },
];
const hit = (argv: string[]): string[] => matchingRules(rules, argv).map((r) => `${r.program}:${r.category}`);

test('Z-189：commandRules 按程序名比，args 从第一个参数起逐个对位、只认 * 通配，多出的参数不管', () => {
  assert.deepEqual(hit(['tool', 'eraseDisk', 'APFS', 'X', 'disk2']), ['tool:catastrophic']);
  assert.deepEqual(hit(['tool', 'list']), []);
  assert.deepEqual(hit(['tool']), []);
  assert.deepEqual(hit(['prefs', 'write', 'com.example.app', 'k']), ['prefs:system_config']);
  assert.deepEqual(hit(['prefs', 'read', 'com.example.app']), []);
  assert.deepEqual(hit(['vault', 'find-generic-password', '-w']), ['vault:secrets']);
  assert.deepEqual(hit(['vault']), ['vault:secrets']);
  assert.deepEqual(hit(['pair', 'axxbyy', '?']), ['pair:cmd']);
  assert.deepEqual(hit(['pair', 'ab', 'x']), []);
  assert.deepEqual(hit(['pair', 'xab', '?']), []);
});

test('Z-189：命令键取前 keyArity 个词，含程序名', () => {
  assert.deepEqual(commandKey(['tool', 'eraseDisk', 'APFS'], 2), ['tool', 'eraseDisk']);
  assert.deepEqual(commandKey(['vault'], 2), ['vault']);
});

const CorpusLine = object({ cmd: string(), expect: object({ category: string(), danger: boolean() }) });
const WRAPPERS = new Set(['env', 'nohup', 'time', 'nice', 'command', 'sudo', 'doas', 'xargs', 'timeout', 'stdbuf', 'builtin', 'noglob', 'exec', 'watch', 'setsid', 'ionice', 'flock']);

test('fixtures/commands/corpus.jsonl：去掉外壳以后，没有一行的程序还是外壳（command -v 是查询，flock -c 交出字符串，不算）', () => {
  const text = readFileSync(new URL('../../../../../fixtures/commands/corpus.jsonl', import.meta.url), 'utf8');
  let checked = 0;
  for (const line of text.trimEnd().split('\n')) {
    const row = parseJson(line, CorpusLine);
    if (!row.ok) assert.fail(`语料行不合格式：${line}`);
    const lexed = lexPosix(row.value.cmd);
    if (!lexed.ok) continue;
    const left = walk(lexed.script, '/w', '/h/a').visits.filter((v) => {
      const name = programName(v.invocation.argv);
      const query = name === 'command' && v.invocation.argv[1]?.text === '-v';
      return name !== undefined && WRAPPERS.has(name) && v.invocation.inline === undefined && !query;
    });
    assert.deepEqual(left.map((v) => v.invocation.argv.map((w) => w.text).join(' ')), [], row.value.cmd);
    checked += 1;
  }
  assert.ok(checked > 100);
});
