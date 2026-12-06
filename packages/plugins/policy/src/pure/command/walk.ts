// 把切好的命令展开成要归类的每个简单命令（05 第 3.5 节第 2 步），连同它运行时的当前目录。
// 子壳、命令替换、复合命令的各段、sh -c 的字符串、交给 shell 的 here-document 都递归进去
// 交给别的程序的 here-document 留在 redirects 里，内联代码的解释器由归类按关键词扫，其余当数据。
// cd 只在整条命令里恰好一个、目标是写明的路径时跟；不跟时路径按这次调用的当前目录，不因此归 cmd_opaque。
// 管道右边是不带脚本参数的 shell：左边是写明的 echo、printf 或 cat 加 here-document 就把内容展开，别的来源记进 piped。
import { resolveWord } from '../paths.js';
import { lexPosix, type Command, type LexFailure, type Redirect, type Script } from './lex.js';
import { programName, unwrap, type Invocation } from './simple.js';

export interface Visit {
  readonly invocation: Invocation;          // 复合命令、子壳自己的重定向也单记一个，argv 为空
  readonly redirects: readonly Redirect[];
  readonly cwd: string;                     // 运行到这里时的当前目录（规范化的绝对路径）
}

export interface Walked {
  readonly visits: readonly Visit[];
  readonly failures: readonly LexFailure[]; // sh -c 的字符串、交给 shell 的 here-document 正文切不开的原因，归类记 cmd_opaque
  readonly piped: readonly PipedSource[];   // 交给 shell 的内容看不见：download 是 curl、wget 下载来的（program_install），其余 opaque
}

export type PipedSource = 'download' | 'opaque';

const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const CD_OPTIONS: ReadonlySet<string> = new Set(['-L', '-P', '-e', '-@']);
const PRINTERS: ReadonlySet<string> = new Set(['echo', 'printf']);
const DOWNLOADERS: ReadonlySet<string> = new Set(['curl', 'wget']);

interface State {
  cwd: string; readonly follow: boolean; readonly home: string; readonly visits: Visit[]; readonly failures: LexFailure[]; readonly piped: PipedSource[];
}

// cd 的目标；不是恰好一个写明的路径（没写、写 -、带变量或命令替换、~user）时为 undefined
function cdTarget(invocation: Invocation, cwd: string, home: string): string | undefined {
  const rest = invocation.argv.slice(1).filter((w) => !CD_OPTIONS.has(w.text));
  const only = rest[0];
  if (rest.length !== 1 || only === undefined || only.text === '-') return undefined;
  return resolveWord(only, cwd, home);
}

function nested(text: string, state: State): void {
  const lexed = lexPosix(text);
  if (lexed.ok) scoped(lexed.script, state);
  else state.failures.push(lexed.reason);
}

// 子壳、命令替换、另起的 shell：里面的 cd 不带出来
function scoped(script: Script, state: State): void {
  const cwd = state.cwd;
  inPlace(script, state);
  state.cwd = cwd;
}

// 从管道读命令的 shell：只有选项，没有脚本参数，也没有 -c
function readsStdin(command: Command): boolean {
  if (command.kind !== 'simple') return false;
  const invocation = unwrap(command.words);
  const program = programName(invocation.argv);
  return program !== undefined && SHELLS.has(program) && invocation.inline === undefined
    && invocation.argv.slice(1).every((w) => w.text.startsWith('-'));
}

// 管道左边交给 shell 的内容：写明的就是要运行的命令原文
function pipedText(command: Command): string | PipedSource {
  if (command.kind !== 'simple') return 'opaque';
  const argv = unwrap(command.words).argv;
  const program = programName(argv) ?? '';
  if (DOWNLOADERS.has(program)) return 'download';
  if (PRINTERS.has(program)) {
    const args = argv.slice(1).filter((w, i) => !(program === 'echo' && i === 0 && /^-[neE]+$/.test(w.text)));
    return args.every((w) => w.exact && w.substitutions.length === 0) ? args.map((w) => w.text).join(' ') : 'opaque';
  }
  const heredoc = command.redirects.find((r) => r.mode === 'heredoc');
  if (program === 'cat' && argv.length === 1 && heredoc !== undefined) {
    const literal = heredoc.target.exact || (heredoc.target.substitutions.length === 0 && !/[$`]/.test(heredoc.target.text));
    return literal ? heredoc.target.text : 'opaque';
  }
  return 'opaque';
}

// 复合命令的各段在同一个 shell 里跑，cd 带到后面；管道里的每个命令各在子壳里
function inPlace(script: Script, state: State): void {
  for (const pipeline of script.pipelines) {
    if (pipeline.commands.length > 1) {
      pipeline.commands.forEach((command, i) => {
        const before = state.cwd;
        visit(command, state);
        const left = pipeline.commands[i - 1];
        if (left !== undefined && readsStdin(command)) {
          const text = pipedText(left);
          if (text === 'download' || text === 'opaque') state.piped.push(text);
          else nested(text, state);
        }
        state.cwd = before;
      });
    } else {
      for (const command of pipeline.commands) visit(command, state);
    }
  }
}

function redirectSubstitutions(redirects: readonly Redirect[], state: State): void {
  for (const r of redirects) for (const sub of r.target.substitutions) scoped(sub, state);
}

function visit(command: Command, state: State): void {
  redirectSubstitutions(command.redirects, state);
  if (command.kind !== 'simple') {
    if (command.redirects.length > 0) state.visits.push({ invocation: unwrap([]), redirects: command.redirects, cwd: state.cwd });
    if (command.kind === 'subshell') { scoped(command.body, state); return; }
    for (const word of command.words) for (const sub of word.substitutions) scoped(sub, state);
    for (const body of command.bodies) inPlace(body, state);
    return;
  }
  for (const word of command.words) for (const sub of word.substitutions) scoped(sub, state);
  const invocation = unwrap(command.words);
  state.visits.push({ invocation, redirects: command.redirects, cwd: state.cwd });
  if (invocation.inline !== undefined) {
    if (invocation.inline.exact) nested(invocation.inline.text, state);
    return;
  }
  const program = programName(invocation.argv);
  if (program !== undefined && SHELLS.has(program)) {
    for (const r of command.redirects) if (r.mode === 'heredoc') nested(r.target.text, state);
  }
  if (program === 'cd' && state.follow) {
    const target = cdTarget(invocation, state.cwd, state.home);
    if (target !== undefined) state.cwd = target;
  }
}

/** 展开一条切好的命令；cwd、home 是这次调用的当前目录和 machine.home。 */
export function walk(script: Script, cwd: string, home: string): Walked {
  const counting: State = { cwd, follow: false, home, visits: [], failures: [], piped: [] };
  scoped(script, counting);
  const cds = counting.visits.filter((v) => programName(v.invocation.argv) === 'cd').length;
  const done = cds === 1 ? { cwd, follow: true, home, visits: [], failures: [], piped: [] } : counting;
  if (done !== counting) scoped(script, done);
  return { visits: done.visits, failures: done.failures, piped: done.piped };
}
