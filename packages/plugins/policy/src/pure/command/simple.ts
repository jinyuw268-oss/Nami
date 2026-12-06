// Two steps before simple command classification (05 Section 3.5 2, 3: the procedure for removing the shell to find the real running; the platform commandRules How do you do it?
// Only the procedures and parameters, in an uncertain category: sudo, xargs Just write down, the categories are classified by the 05 rule.
// (a) A shell list; npx, docker exec, direnv exec This type of environment operator is not stripped (Claude Code Same.
import type { PolicyPlatformData } from '@product/protocol';
import type { Word } from './lex.js';

export interface Invocation {
  readonly argv: readonly Word[];   // After the shell is removed: program name plus parameters; only variable values are empty
  readonly sudo: boolean;           // The long run.sudo Run, group in separate entries system_config
  readonly xargs: boolean;          // The long run.xargs Run, parameters are processed by "uncertainty"
  readonly inline?: Word;           // sh -c '...', flock... -c'...'type string, grouping in a retangible cut-off
  readonly guessed?: true;          // The shell is accompanied by unknown options, guess it's not a value; if you're wrong, the program name is wrong, and the classification should not be downgraded on that basis.
}

export type CommandRule = PolicyPlatformData['commandRules'][number];

interface Wrapper {
  readonly flags?: ReadonlySet<string>;       // options without value;cases with this column, with options not available in either column guessed
  readonly withValue: ReadonlySet<string>;    // Options with a value
  readonly notRunning?: ReadonlySet<string>;  // Command not running after when appearing in the first parameter (command -v Only search)
  readonly assignments?: true;                // There's still a way to go.NAME=...(env)
  readonly positionals?: number;              // option, the number of fixed parameters in front of the command (in the order)timeout The time, flock_Other Organiser
  readonly inlineOption?: ReadonlySet<string>; // When you fix the parameters and this option, the next word is given to sh -c Command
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

/** Name of application: Part after the last slash of the first word; for those who do not have words undefined. */
export function programName(argv: readonly Word[]): string | undefined {
  const first = argv[0];
  return first === undefined ? undefined : baseName(first.text);
}

// Skip the shell's own option and return to the next word position; yes flags Options unknown to either column when in one column (excluding --x Write it down.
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

// sh, bash The kind of belt--c (may be combined with other single-letter options, such as -lc) When the first word after the option is to run the command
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

// * Only a matching character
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

/** The rules of the platform commands on the top, in order of the list.argv It's the program name and parameters after the shell is removed.*/
export function matchingRules(rules: readonly CommandRule[], argv: readonly string[]): CommandRule[] {
  const first = argv[0];
  if (first === undefined) return [];
  const program = baseName(first);
  return rules.filter((rule) => rule.program === program && (rule.args ?? []).every((pattern, i) => {
    const arg = argv[i + 1];
    return arg !== undefined && globMatches(pattern, arg);
  }));
}

/** Command Key: Front keyArity A word, including a program name.*/
export function commandKey(argv: readonly string[], keyArity: number): string[] {
  return argv.slice(0, keyArity);
}
