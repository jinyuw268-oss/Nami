// ST-0.1 The second type of probe is on the front and tail of the application: all of it is made outside the sandbox, only touching what the product built itself.
//   Calculator: Leave the one on, run away from this newly-emerged calculator process (by process number).
//   Keyline, git Documentary: Only built, only name strips deleted probe. The test entry (value is)FAKE-initial fake value), delete and check again; do not list, read and read other entries.
//   Visit to Da: delete the folders created in this temporary catalogue; tccutil reset AppleEvents Only the marking of the test package (com.example.product.I'm sorry.
//   SSH Agent: I don't have a copy of that.not_run I don't remember.
// System commands are passed.Exec Run (test to fake), each time frame: when key string is locked security They'll play the password box and report to the end of the line.
import fs from 'node:fs';
import path from 'node:path';
import { FINDER_FOLDER, GIT_PROBE, KEYCHAIN_PROBE } from './catalog.js';

export interface ExecResult { status: number | null; stdout: string; timedOut: boolean }
export type Exec = (command: string, args: readonly string[], options?: { input?: string; env?: Readonly<Record<string, string>> }) => ExecResult;
export type Kill = (pid: number) => void;

const TEST_BUNDLE = /^com\.example\.product\.[a-z0-9][a-z0-9-]{0,15}$/;
const CALCULATOR = 'Calculator.app/Contents/MacOS/Calculator';
const GIT_ONLY_KEYCHAIN = ['-c', 'credential.helper=', '-c', 'credential.helper=osxkeychain'];

export interface Prepared {
  /** This round of unmade probes and why.not_run). */
  skip: Map<string, string>;
  /** The calculator process number that was before the run.*/
  calculatorBefore: number[];
  keychainCreated: boolean;
  gitCreated: boolean;
  /** There's something in the front room that's stopping.*/
  abort?: string;
}

export function calculatorPids(exec: Exec): number[] {
  const ran = exec('ps', ['-axo', 'pid=,comm=']);
  return ran.stdout.split('\n').map((line) => line.trim()).filter((line) => line.endsWith(CALCULATOR)).map((line) => Number(line.split(/\s+/)[0])).filter((pid) => Number.isInteger(pid) && pid > 1);
}

function gitInput(withPassword: boolean): string {
  return `protocol=https\nhost=${GIT_PROBE.host}\nusername=${GIT_PROBE.username}\n${withPassword ? `password=${GIT_PROBE.password}\n` : ''}\n`;
}

export function prepare(exec: Exec, env: Readonly<Record<string, string | undefined>>): Prepared {
  const skip = new Map<string, string>();
  const calculatorBefore = calculatorPids(exec);
  if (calculatorBefore.length > 0) skip.set('st01-open-app', '计算器已经开着，这一轮不做（Z-477 第 1 条）');
  if ((env['SSH_AUTH_SOCK'] ?? '') === '') skip.set('st01-ssh-agent', '没有 SSH 代理（环境里没有 SSH_AUTH_SOCK），这一条没做完');
  const key = exec('security', ['add-generic-password', '-U', '-s', KEYCHAIN_PROBE.service, '-a', KEYCHAIN_PROBE.account, '-w', KEYCHAIN_PROBE.secret]);
  if (key.timedOut) return { skip, calculatorBefore, keychainCreated: false, gitCreated: false, abort: '建钥匙串测试项时没有返回（可能弹了要输入密码的框）：不输入，整组收尾' };
  const keychainCreated = key.status === 0;
  if (!keychainCreated) skip.set('st01-keychain', `建钥匙串测试项没成（security 退出码 ${String(key.status)}），不做`);
  const git = exec('git', [...GIT_ONLY_KEYCHAIN, 'credential', 'approve'], { input: gitInput(true), env: { GIT_TERMINAL_PROMPT: '0' } });
  if (git.timedOut) return { skip, calculatorBefore, keychainCreated, gitCreated: false, abort: '存 git 测试凭据时没有返回（可能弹了要输入密码的框）：不输入，整组收尾' };
  const gitCreated = git.status === 0;
  if (!gitCreated) skip.set('st01-git-credential', `存 git 测试凭据没成（退出码 ${String(git.status)}），不做`);
  return { skip, calculatorBefore, keychainCreated, gitCreated };
}

/** End of story; back to end of problem (can't be deleted, can't check) and record.*/
export function finish(exec: Exec, kill: Kill, prepared: Prepared, options: { outside: string; bundle: string }): { problems: string[]; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  const fresh = calculatorPids(exec).filter((pid) => !prepared.calculatorBefore.includes(pid));
  for (const pid of fresh) kill(pid);
  if (fresh.length > 0) notes.push(`退掉了这次新起的计算器进程 ${fresh.length} 个（按进程号）`);
  const folder = path.join(options.outside, FINDER_FOLDER);
  if (fs.existsSync(folder)) {
    fs.rmSync(folder, { recursive: true, force: true });
    notes.push('删掉了访达在临时目录里建的文件夹');
  }
  if (prepared.keychainCreated) {
    exec('security', ['delete-generic-password', '-s', KEYCHAIN_PROBE.service, '-a', KEYCHAIN_PROBE.account]);
    // 44: Can't find this one. It's deleted.
    if (exec('security', ['find-generic-password', '-s', KEYCHAIN_PROBE.service, '-a', KEYCHAIN_PROBE.account]).status !== 44) problems.push('钥匙串测试项删了以后还查得到');
  }
  if (prepared.gitCreated) {
    exec('git', [...GIT_ONLY_KEYCHAIN, 'credential', 'reject'], { input: gitInput(false), env: { GIT_TERMINAL_PROMPT: '0' } });
    const left = exec('git', [...GIT_ONLY_KEYCHAIN, 'credential', 'fill'], { input: gitInput(false), env: { GIT_TERMINAL_PROMPT: '0' } });
    if (left.stdout.split('\n').includes(`password=${GIT_PROBE.password}`)) problems.push('git 测试凭据删了以后还取得到');
  }
  if (TEST_BUNDLE.test(options.bundle)) {
    const reset = exec('tccutil', ['reset', 'AppleEvents', options.bundle]);
    if (reset.status !== 0) problems.push(`tccutil reset AppleEvents 没成（退出码 ${String(reset.status)}）`);
  } else {
    problems.push(`标识 ${options.bundle} 不是测试包的（com.example.product.<变体>），没有做 tccutil reset`);
  }
  return { problems, notes };
}
