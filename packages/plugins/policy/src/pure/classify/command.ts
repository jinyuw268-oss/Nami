// CommandClassifier (05 Section 3.5): The original order is several ClassifiedAction From left to right, by simple order, the same Gerry by the rules.
// Rules not related to the system (git, npm, pip, curl, ssh, rm Category I) is written here; rules containing the name of the system-specific program are derived only from the Platform list commandRules (12.4).
// The commands that don't hit do the action.cmd (4.2 Step 1)
import type { ActionCategory, ActionTarget, ClassifiedAction } from '@product/protocol';
import { INLINE_KEYWORDS, INTERPRETERS } from '../data.js';
import { lexPosix, type Word } from '../command/lex.js';
import { commandKey, matchingRules, programName } from '../command/simple.js';
import { walk, type Visit } from '../command/walk.js';
import { resolveWord } from '../paths.js';
import { blocksProductPath, deleteCategory, isCatastrophic, writeCategory, writeOverlays, type Place } from './place.js';

export interface CommandEnv extends Place {
  readonly cwd: string;
}
export interface CommandResult {
  readonly actions: ClassifiedAction[];
  /** Command keys for the whole order: application for sandboxes, directly connected to the object (9.1); cmd_opaque It's the whole text.*/
  readonly key: string[];
}

const WRITE_REDIRECTS: ReadonlySet<string> = new Set(['write', 'append', 'read_write']);
const PUBLISHERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([['npm', new Set(['publish'])], ['pnpm', new Set(['publish'])], ['yarn', new Set(['publish', 'npm'])]]);
const INSTALLERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['npm', new Set(['install', 'i', 'add', 'ci', 'isntall'])], ['pnpm', new Set(['install', 'i', 'add', 'dlx'])], ['yarn', new Set(['install', 'add', 'dlx'])],
  ['bun', new Set(['install', 'add', 'x'])], ['pip', new Set(['install'])], ['pip3', new Set(['install'])], ['cargo', new Set(['install'])],
  ['go', new Set(['install'])], ['gem', new Set(['install'])],
]);
const RUNNERS: ReadonlySet<string> = new Set(['npx', 'pipx', 'uvx', 'bunx']);
const CURL_DATA = /^(?:-d|--data.*|-F|--form.*|-T|--upload-file|--json)$/;
const WRITE_METHODS = /^(?:POST|PUT|PATCH|DELETE)$/i;
const SSH_VALUE: ReadonlySet<string> = new Set(['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-P', '-Q', '-R', '-S', '-W', '-w', '-B', '-s', '-X']);
const REMOTE = /^(?:rsync:\/\/)?(?:[^@/:\s]+@)?([A-Za-z0-9.-]*[A-Za-z][A-Za-z0-9.-]*|\[[0-9a-fA-F:]+\]):/;
const GIT_VALUE: ReadonlySet<string> = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
const FORCE = /^(?:-f|--force|--force-with-lease.*|--force-if-includes)$/;

class Collector {
  readonly actions: ClassifiedAction[] = [];
  private readonly seen = new Set<string>();
  readonly env: CommandEnv;
  readonly text: string;
  constructor(env: CommandEnv, text: string) { this.env = env; this.text = text; }

  add(category: ActionCategory, target: ActionTarget, evidence: string): void {
    const id = `${category} ${JSON.stringify(target)}`;
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.actions.push({ category, target, recognizedBy: 'pattern', evidence: [evidence] });
  }
  command(category: ActionCategory, key: readonly string[], evidence: string): void {
    this.add(category, { kind: 'command', key: [...key], text: this.text }, evidence);
  }
}

// (a) The name of the application is not followed by the word of the option; withValue the option to eat the next word -- then it's all counted.
function operands(argv: readonly Word[], withValue: ReadonlySet<string> = new Set()): Word[] {
  const out: Word[] = [];
  let rest = false;
  for (let at = 1; at < argv.length; at += 1) {
    const word = argv[at];
    if (word === undefined) continue;
    if (rest || !word.text.startsWith('-') || word.text === '-') out.push(word);
    else if (word.text === '--') rest = true;
    else if (withValue.has(word.text)) at += 1;
  }
  return out;
}

// Common spelling (in %2)rm -rf*: The previous section of the directory is root, the main directory, and the system position is identified as such catastrophic
function globBase(word: Word, cwd: string, home: string): string | undefined {
  if (word.substitutions.length > 0 || word.text.includes('$')) return undefined;
  const star = word.text.search(/[*?[]/);
  if (star < 0) return undefined;
  const dir = word.text.slice(0, word.text.lastIndexOf('/', star) + 1) || '.';
  return resolveWord({ ...word, text: dir, exact: true }, cwd, home);
}

function deleteTarget(word: Word, program: string, visit: Visit, c: Collector): void {
  const { env } = c;
  const path = resolveWord(word, visit.cwd, env.machine.home);
  if (path === undefined) {
    const base = globBase(word, visit.cwd, env.machine.home);
    if (base !== undefined && isCatastrophic(base, env)) c.add('catastrophic', { kind: 'path', path: base, op: 'delete' }, `删除 ${base} 下的全部内容`);
    else c.command('fs_delete', [program, word.text], `${program} 的目标 ${word.text} 不确定`);
    return;
  }
  const category = deleteCategory(path, env);
  if (category === 'fs_delete') c.command('fs_delete', [program, path], `删除 ${path}`);
  else c.add(category, { kind: 'path', path, op: 'delete' }, category === 'fs_outside' ? `${path} 在工作文件夹外` : `删除 ${path}`);
}

function writeTarget(word: Word, program: string, visit: Visit, c: Collector, op: 'write' | 'move' = 'write'): void {
  const { env } = c;
  const path = resolveWord(word, visit.cwd, env.machine.home);
  if (path === undefined) return;
  const category = writeCategory(path, env);
  if (category !== 'fs_write') c.add(category, { kind: 'path', path, op }, category === 'fs_outside' ? `${path} 在工作文件夹外` : `写入 ${path}`);
  for (const overlay of writeOverlays(path, env)) c.command(overlay, [program, path], `写入 ${path}`);
}

function moveSource(word: Word, visit: Visit, c: Collector): void {
  const path = resolveWord(word, visit.cwd, c.env.machine.home);
  if (path === undefined) return;
  const category = writeCategory(path, c.env);
  if (category === 'fs_outside' || category === 'product_protected') c.add(category, { kind: 'path', path, op: 'move' }, `从 ${path} 移走`);
}

function hostOf(text: string): string | undefined {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(text);
  return m?.[1]?.toLowerCase();
}

function git(argv: readonly Word[], c: Collector, visit: Visit): void {
  const words = argv.map((w) => w.text);
  let at = 1;
  while (at < words.length && (words[at] ?? '').startsWith('-')) at += GIT_VALUE.has(words[at] ?? '') ? 2 : 1;
  const sub = words[at];
  const rest = words.slice(at + 1);
  const restOperands = operands(argv.slice(at));
  if (sub === 'clean') {
    const category = deleteCategory(visit.cwd, c.env);
    if (category === 'fs_delete') c.command('fs_delete', ['git', 'clean'], 'git clean 删除未跟踪的文件');
    else c.add(category, { kind: 'path', path: visit.cwd, op: 'delete' }, 'git clean 删除未跟踪的文件');
  } else if ((sub === 'reset' && rest.includes('--hard')) || (sub === 'checkout' && rest.includes('--')) || sub === 'restore'
    || (sub === 'stash' && (rest[0] === 'drop' || rest[0] === 'clear'))
    || (sub === 'branch' && rest.some((r) => r === '-D' || r === '-df' || r === '-fd' || (r === '--delete' && rest.includes('--force'))))) {
    c.command('discard_changes', ['git', sub], `git ${sub} 会丢弃改动`);
  } else if (sub === 'push') {
    const remote = restOperands[0]?.text;
    c.command('publish', remote === undefined ? ['git', 'push'] : ['git', 'push', remote], 'git push 推到远端');
    if (rest.some((r) => FORCE.test(r)) || restOperands.slice(1).some((w) => w.text.startsWith('+'))) {
      c.command('discard_changes', ['git', 'push'], '强制推送会覆盖远端的提交');
    }
  }
}

function generic(program: string, argv: readonly Word[], visit: Visit, c: Collector): void {
  const words = argv.map((w) => w.text);
  const args = operands(argv);
  const sub = args[0]?.text;
  if (program === 'rm' || program === 'rmdir' || program === 'unlink') {
    for (const word of args) deleteTarget(word, program, visit, c);
    if (visit.invocation.xargs) c.command('fs_outside', [program], `xargs ${program} 的目标不确定，按工作文件夹外算`);
  } else if (program === 'find' && words.includes('-delete')) {
    const roots = argv.slice(1, Math.max(1, argv.findIndex((w, i) => i > 0 && /^[-(!]/.test(w.text))));
    for (const word of roots.length > 0 ? roots : [{ text: '.', exact: true, tilde: false, assignment: false, substitutions: [] }]) deleteTarget(word, 'find', visit, c);
  } else if (program === 'git') {
    git(argv, c, visit);
  } else if (sub !== undefined && PUBLISHERS.get(program)?.has(sub) === true) {
    c.command('publish', [program, sub], `${program} ${sub} 发布出去`);
  } else if (sub !== undefined && INSTALLERS.get(program)?.has(sub) === true) {
    c.command('program_install', [program, sub], `${program} ${sub} 下载并运行别人的代码`);
  } else if (RUNNERS.has(program)) {
    c.command('program_install', sub === undefined ? [program] : [program, sub], `${program} 下载并运行别人的代码`);
  } else if (program === 'gh' && ((sub === 'pr' && (args[1]?.text === 'create' || args[1]?.text === 'merge')) || (sub === 'release' && args[1]?.text !== 'list' && args[1]?.text !== 'view'))) {
    c.command('publish', sub === 'pr' ? ['gh', 'pr', args[1]?.text ?? ''] : ['gh', 'release'], `gh ${sub} 发布出去`);
  } else if (program === 'docker' && sub === 'push') {
    c.command('publish', ['docker', 'push'], 'docker push 推到远端');
  } else if (program === 'curl' || program === 'wget') {
    const writes = program === 'curl'
      ? words.some((w, i) => CURL_DATA.test(w) || /^-d./.test(w) || ((w === '-X' || w === '--request') && WRITE_METHODS.test(words[i + 1] ?? '')) || /^-X(POST|PUT|PATCH|DELETE)$/i.test(w))
      : words.some((w) => w.startsWith('--post-') || /^--method=(POST|PUT|PATCH|DELETE)$/i.test(w));
    const host = words.map(hostOf).find((h) => h !== undefined) ?? '-';
    if (writes) c.command('submit', [program, host], `${program} 向 ${host} 发出写请求`);
  } else if (program === 'ssh' || program === 'sftp') {
    const host = operands(argv, SSH_VALUE)[0]?.text.replace(/^[^@]*@/, '');
    if (host !== undefined) { c.command('submit', [program, host], `${program} 连到 ${host}`); c.command('net_direct', [program, host], `${program} 不经代理直接联网`); }
  } else if (program === 'scp' || program === 'rsync') {
    const host = args.map((w) => REMOTE.exec(w.text)?.[1]).find((h) => h !== undefined);
    if (host !== undefined) { c.command('submit', [program, host], `${program} 传到 ${host}`); c.command('net_direct', [program, host], `${program} 不经代理直接联网`); }
  } else if (program === 'cp' || program === 'mv') {
    const valued = operands(argv, new Set(['-t', '-S']));
    const t = words.indexOf('-t');
    const dest = t > 0 ? argv[t + 1] : valued.length >= 2 ? valued[valued.length - 1] : undefined;
    if (program === 'mv') for (const source of valued.filter((w) => w !== dest)) moveSource(source, visit, c);
    if (dest !== undefined) writeTarget(dest, program, visit, c, program === 'mv' ? 'move' : 'write');
  } else if (program === 'tee' || program === 'touch' || program === 'mkdir') {
    for (const word of operands(argv, new Set(['-m', '-r', '-d', '-t']))) writeTarget(word, program, visit, c);
  } else if (program === 'eval') {
    c.command('cmd_opaque', [c.text], 'eval 运行拼出来的命令');
  } else if ((program === 'source' || program === '.') && args.some((w) => !w.exact)) {
    c.command('cmd_opaque', [c.text], `${program} 读入的内容看不见`);
  }
}

// Inline Code (inline)python -c, node -e It's for the interpreter.here-document)Scanning by keyword (3.5 Step 4)
function inlineCode(program: string, argv: readonly Word[], visit: Visit, c: Collector): void {
  const options = INTERPRETERS.get(program);
  if (options === undefined) return;
  const at = argv.findIndex((w, i) => i > 0 && options.has(w.text));
  const scriptGiven = operands(argv).some((w) => w.text !== '-');
  const code = at > 0 ? argv[at + 1]?.text : scriptGiven ? undefined : visit.redirects.find((r) => r.mode === 'heredoc')?.target.text;
  if (code === undefined) return;
  for (const group of INLINE_KEYWORDS) {
    const hit = group.words.find((w) => code.includes(w));
    if (hit !== undefined) c.command(group.category, group.category === 'cmd_opaque' ? [c.text] : [program], `内联代码里有 ${hit}`);
  }
}

const OPTION_VALUE = /^--?[^=\s]+=(.+)$/;

// Default and watch-only: parameters, options values (--x= Path), redirective data directories or installed locations, without reading or writing directly.
// Unleashing completely, the reading and writing of the latter is by slot.
function protectedMentions(visit: Visit, c: Collector): void {
  const words = [...visit.invocation.argv.slice(1), ...visit.redirects.map((r) => r.target)];
  for (const word of words) {
    const value = OPTION_VALUE.exec(word.text)?.[1];
    for (const w of value === undefined ? [word] : [word, { ...word, text: value }]) {
      const path = resolveWord(w, visit.cwd, c.env.machine.home);
      if (path !== undefined && blocksProductPath(path, c.env)) c.add('product_protected', { kind: 'path', path, op: 'read' }, `${path} 是本产品的数据目录或安装位置`);
    }
  }
}

function visitActions(visit: Visit, c: Collector): void {
  const { invocation } = visit;
  const program = programName(invocation.argv);
  const shown = program ?? 'sh';
  for (const r of visit.redirects) if (WRITE_REDIRECTS.has(r.mode)) writeTarget(r.target, shown, visit, c);
  protectedMentions(visit, c);
  if (program === undefined) return;
  if (invocation.guessed === true) c.command('cmd_opaque', [c.text], '外壳的选项认不准，后面的程序可能认错');
  if (invocation.sudo) c.command('system_config', ['sudo', program], `用 sudo 运行 ${program}`);
  if (invocation.inline !== undefined && !invocation.inline.exact) c.command('cmd_opaque', [c.text], `${program} 运行的字符串带变量或命令替换`);
  generic(program, invocation.argv, visit, c);
  const words = invocation.argv.map((w) => w.text);
  for (const rule of matchingRules(c.env.platform.commandRules, words)) {
    c.command(rule.category, commandKey(words, rule.keyArity), `平台规则：${[rule.program, ...(rule.args ?? [])].join(' ')}`);
  }
  inlineCode(program, invocation.argv, visit, c);
}

/** (a) Categorizing an order; cwd is the current standardized directory (in)ToolCallFacts.program.cwd, without the working folder root)*/
export function classifyCommand(text: string, env: CommandEnv): CommandResult {
  const c = new Collector(env, text);
  const lexed = lexPosix(text);
  if (!lexed.ok) {
    c.command('cmd_opaque', [text], `命令切不开：${lexed.reason}`);
    return { actions: c.actions, key: [text] };
  }
  const walked = walk(lexed.script, env.cwd, env.machine.home);
  for (const visit of walked.visits) visitActions(visit, c);
  for (const failure of walked.failures) c.command('cmd_opaque', [text], `交给 shell 的内容切不开：${failure}`);
  for (const source of walked.piped) {
    if (source === 'download') c.command('program_install', [text], '下载来的内容直接交给 shell 运行');
    else c.command('cmd_opaque', [text], '交给 shell 的内容看不见');
  }
  const opaque = c.actions.some((a) => a.category === 'cmd_opaque');
  const keyed = c.actions.find((a) => a.target.kind === 'command');
  const first = walked.visits.find((v) => v.invocation.argv.length > 0)?.invocation.argv[0]?.text;
  const key = opaque ? [text] : keyed?.target.kind === 'command' ? keyed.target.key : first === undefined ? [text] : [first];
  return { actions: c.actions, key };
}
