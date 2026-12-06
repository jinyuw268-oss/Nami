// 简单命令归类之前的两步（05 第 3.5 节第 2、3 步）：去掉外壳找出真正运行的程序；平台的 commandRules 怎么对上。
// 只找程序和参数，不定类别：sudo、xargs 只记下来，类别由归类按 05 的规则表定。
// 外壳名单照；npx、docker exec、direnv exec 这类环境运行器不剥（Claude Code 同）。
import type { PolicyPlatformData } from '@product/protocol';
import type { Word } from './lex.js';

export interface Invocation {
  readonly argv: readonly Word[];   // 去掉外壳以后：程序名加参数；只有变量赋值时为空
  readonly sudo: boolean;           // 经 sudo 运行，归类另记 system_config
  readonly xargs: boolean;          // 经 xargs 运行，参数按“不确定”处理
  readonly inline?: Word;           // sh -c '…'、flock … -c '…' 一类的字符串，归类递归切开
  readonly guessed?: true;          // 外壳带了不认识的选项，猜它不带取值；猜错时程序名不对，归类不得据此放低
}

export type CommandRule = PolicyPlatformData['commandRules'][number];

interface Wrapper {
  readonly flags?: ReadonlySet<string>;       // 不带取值的选项；有这一栏的外壳，两栏都没有的选项记 guessed
  readonly withValue: ReadonlySet<string>;    // 带一个取值的选项
  readonly notRunning?: ReadonlySet<string>;  // 出现在第一个参数时不运行后面的命令（command -v 只查找）
  readonly assignments?: true;                // 选项后面还可以有 NAME=…（env）
  readonly positionals?: number;              // 选项后面、命令前面的固定参数个数（timeout 的时长、flock 的锁文件）
  readonly inlineOption?: ReadonlySet<string>; // 固定参数后面跟这个选项时，下一个字是交给 sh -c 的命令
  readonly flag?: 'sudo' | 'xargs';
}

const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map<string, Wrapper>([
  ['env', { withValue: new Set(['-u', '-S', '-C', '-P']), assignments: true }],
  ['nohup', { withValue: new Set() }],
  ['time', { withValue: new Set() }],
  ['nice', { withValue: new Set(['-n']) }],
  ['command', { withValue: new Set(), notRunning: new Set(['-v', '-V']) }],
  ['timeout', { flags: new Set(['-v', '--verbose', '--foreground', '--preserve-status']), withValue: new Set(['-s', '-k', '--signal', '--kill-after']), positionals: 1 }],
  ['stdbuf', { withValue: new Set(['-i', '-o', '-e']) }],
  ['builtin', { withValue: new Set() }],
  ['noglob', { withValue: new Set() }],
  ['exec', { flags: new Set(['-c', '-l', '-cl', '-lc']), withValue: new Set(['-a']) }],
  ['watch', { flags: new Set(['-b', '-c', '-d', '-e', '-g', '-p', '-t', '-x', '--beep', '--color', '--differences', '--errexit', '--chgexit', '--precise', '--no-title', '--exec']), withValue: new Set(['-n', '--interval']) }],
  ['setsid', { flags: new Set(['-c', '-f', '-w', '--ctty', '--fork', '--wait']), withValue: new Set() }],
  ['ionice', { flags: new Set(['-t', '--ignore']), withValue: new Set(['-c', '-n', '--class', '--classdata']), notRunning: new Set(['-p', '-P', '-u', '--pid', '--pgid', '--uid']) }],
  ['flock', { flags: new Set(['-s', '-x', '-e', '-n', '-u', '-o', '-F', '--shared', '--exclusive', '--nonblock', '--unlock', '--close', '--no-fork', '--verbose']), withValue: new Set(['-w', '-E', '--timeout', '--wait', '--conflict-exit-code']), positionals: 1, inlineOption: new Set(['-c', '--command']) }],
  ['sudo', { withValue: new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U', '-T']), flag: 'sudo' }],
  ['doas', { withValue: new Set(['-u', '-a']), notRunning: new Set(['-C']), flag: 'sudo' }],
  ['xargs', { withValue: new Set(['-n', '-I', '-J', '-L', '-P', '-R', '-S', '-s', '-d', '-E', '-a']), flag: 'xargs' }],
]);
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);

function baseName(text: string): string {
  return text.slice(text.lastIndexOf('/') + 1);
}

/** 程序名：第一个字最后一个斜杠后面的部分；没有字时为 undefined。 */
export function programName(argv: readonly Word[]): string | undefined {
  const first = argv[0];
  return first === undefined ? undefined : baseName(first.text);
}

// 跳过外壳自己的选项，返回下一个字的位置；有 flags 一栏时，两栏都不认识的选项（不含 --x=… 写法）记下来
function skipOptions(words: readonly Word[], start: number, wrapper: Wrapper, unknown: { guessed: boolean }): number {
  let at = start;
  for (;;) {
    const text = words[at]?.text;
    if (text === undefined || !text.startsWith('-') || text === '-') return at;
    if (text === '--') return at + 1;
    if (wrapper.flags !== undefined && !wrapper.flags.has(text) && !wrapper.withValue.has(text) && !text.includes('=')) unknown.guessed = true;
    at += wrapper.withValue.has(text) ? 2 : 1;
  }
}

export function unwrap(words: readonly Word[]): Invocation {
  let at = 0;
  let sudo = false;
  let xargs = false;
  let inline: Word | undefined;
  const unknown = { guessed: false };
  while (words[at]?.assignment === true) at += 1;
  for (;;) {
    const name = programName(words.slice(at));
    const wrapper = name === undefined ? undefined : WRAPPERS.get(name);
    if (wrapper === undefined) break;
    const first = words[at + 1]?.text;
    if (first !== undefined && wrapper.notRunning?.has(first) === true) break;
    let next = skipOptions(words, at + 1, wrapper, unknown);
    if (wrapper.assignments === true) while (words[next]?.assignment === true) next += 1;
    next += wrapper.positionals ?? 0;
    if (wrapper.inlineOption?.has(words[next]?.text ?? '') === true) { inline = words[next + 1]; break; }
    if (next >= words.length) break;
    if (wrapper.flag === 'sudo') sudo = true;
    if (wrapper.flag === 'xargs') xargs = true;
    at = next;
  }
  const argv = words.slice(at);
  inline ??= shellString(argv);
  const got: Invocation = inline === undefined ? { argv, sudo, xargs } : { argv, sudo, xargs, inline };
  return unknown.guessed ? { ...got, guessed: true } : got;
}

// sh、bash 一类带 -c（可与别的单字母选项合写，如 -lc）时，选项后的第一个字是要运行的命令
function shellString(argv: readonly Word[]): Word | undefined {
  const name = programName(argv);
  if (name === undefined || !SHELLS.has(name)) return undefined;
  for (let at = 1; at < argv.length; at += 1) {
    const text = argv[at]?.text ?? '';
    if (!text.startsWith('-') || text.startsWith('--')) return undefined;
    if (text.slice(1).includes('c')) return argv[at + 1];
  }
  return undefined;
}

// 只认 * 一种通配，表示任意个字符
function globMatches(pattern: string, text: string): boolean {
  const parts = pattern.split('*');
  const head = parts[0] ?? '';
  const tail = parts.length > 1 ? (parts[parts.length - 1] ?? '') : '';
  if (parts.length === 1) return pattern === text;
  if (!text.startsWith(head) || text.length < head.length + tail.length || !text.endsWith(tail)) return false;
  let at = head.length;
  for (const middle of parts.slice(1, -1)) {
    const found = text.indexOf(middle, at);
    if (found < 0 || found + middle.length > text.length - tail.length) return false;
    at = found + middle.length;
  }
  return true;
}

/** 对上的平台命令规则，按清单里的先后。argv 是去掉外壳以后的程序名加参数。 */
export function matchingRules(rules: readonly CommandRule[], argv: readonly string[]): CommandRule[] {
  const first = argv[0];
  if (first === undefined) return [];
  const program = baseName(first);
  return rules.filter((rule) => rule.program === program && (rule.args ?? []).every((pattern, i) => {
    const arg = argv[i + 1];
    return arg !== undefined && globMatches(pattern, arg);
  }));
}

/** 命令键：前 keyArity 个词，含程序名。 */
export function commandKey(argv: readonly string[], keyArity: number): string[] {
  return argv.slice(0, keyArity);
}
