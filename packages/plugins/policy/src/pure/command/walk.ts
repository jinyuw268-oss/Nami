// Expand the cut command into every simple command to be classified (05 Section 3.5 step 2), along with its current directory when running.
// Subhulls, replacement orders, composite parts, sh -c, and then you can have the string.shell It's...here-document They're all back in.
// Give it to another program.here-document Stay redirects In, the inline code interpreter is sorted and scrambled by keyword, the rest when data is available.
// cd Only one in the whole command, following the stated path; the current directory used in the in-time path is not returned cmd_opaque.
// The right of the pipe is without script parameters.shell: The left is written echo, printf or cat Add here-document Just expand the content and write in the other sources.piped.
import { resolveWord } from '../paths.js';
import { lexPosix, type Command, type LexFailure, type Redirect, type Script } from './lex.js';
import { programName, unwrap, type Invocation } from './simple.js';

export interface Visit {
  readonly invocation: Invocation;          // Composite commands, and the sub-hulls themselves are singled out.argv Empty
  readonly redirects: readonly Redirect[];
  readonly cwd: string;                     // Current directory running here (a regularized absolute path)
}

export interface Walked {
  readonly visits: readonly Visit[];
  readonly failures: readonly LexFailure[]; // sh -c, and then you can have the string.shell It's...here-document The reason why the body is indisposed.cmd_opaque
  readonly piped: readonly PipedSource[];   // Here.shell The content is not visible: download Yes.curl, wget Downloaded (from)program_install), the rest opaque
}

export type PipedSource = 'download' | 'opaque';

const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const CD_OPTIONS: ReadonlySet<string> = new Set(['-L', '-P', '-e', '-@']);
const PRINTERS: ReadonlySet<string> = new Set(['echo', 'printf']);
const DOWNLOADERS: ReadonlySet<string> = new Set(['curl', 'wget']);

interface State {
  cwd: string; readonly follow: boolean; readonly home: string; readonly visits: Visit[]; readonly failures: LexFailure[]; readonly piped: PipedSource[];
}

// cd target;not exactly a stated path (not written, written - with variable or command replacement, ~user)undefined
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

// Subhull, replace the command, and then the other one.shell Inside cd Don't bring it out.
function scoped(script: Script, state: State): void {
  const cwd = state.cwd;
  inPlace(script, state);
  state.cwd = cwd;
}

// You read the orders from the pipe.shell: Only options, no script parameters, no --c
function readsStdin(command: Command): boolean {
  if (command.kind !== 'simple') return false;
  const invocation = unwrap(command.words);
  const program = programName(invocation.argv);
  return program !== undefined && SHELLS.has(program) && invocation.inline === undefined
    && invocation.argv.slice(1).every((w) => w.text.startsWith('-'));
}

// Hand it to the left.shell The text of the order is the original one that is to be run.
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

// The Composite commands are in the same paragraph shell Run inside.cd Take them back; every command in the pipe is in the subhumour.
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

/** and spread a fine command; cwd, home It's the current directory and the machine.home. */
export function walk(script: Script, cwd: string, home: string): Walked {
  const counting: State = { cwd, follow: false, home, visits: [], failures: [], piped: [] };
  scoped(script, counting);
  const cds = counting.visits.filter((v) => programName(v.invocation.argv) === 'cd').length;
  const done = cds === 1 ? { cwd, follow: true, home, visits: [], failures: [], piped: [] } : counting;
  if (done !== counting) scoped(script, done);
  return { visits: done.visits, failures: done.failures, piped: done.piped };
}
