// 界面测试起的本机服务：单独运行模式的 dev:service（08 第 9.4 节），数据目录在 out/tmp/<运行号>/ 下，只绑 127.0.0.1，界面用真的构建产物
// （packages/ui/dist-web，先 build:ui）。登录码只在程序里传：不打印、不进日志和报告；报错里出现的一律先抹掉（scrub）。
// 只停自己起的这个进程号：stop 发 SIGTERM，到点还没退出补发 SIGKILL 并在结果里写明；kill 发 SIGKILL（1-4 的强杀）；都等它真的退出；登记进 processRegistry。
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { NODE_REQUIRED_ARGS, parseServiceToShellLine } from '@product/protocol';
import { processRegistry, tempDir } from '@product/testkit';
import { repoRoot } from '../check/lib/files.js';
import { isRecord, parseJsonObject } from '../check/lib/json.js';

export const UI_DIST = path.join(repoRoot, 'packages', 'ui', 'dist-web');

/** 抹掉登录码、登录地址的片段和会话令牌，再拿去打印或抛错。 */
export function scrub(text: string): string {
  return text.replace(/lgc_[A-Za-z0-9_-]+/g, 'lgc_…').replace(/#login=[^\s"']*/g, '#login=…').replace(/ses_[A-Za-z0-9_-]+/g, 'ses_…');
}

export interface UiService {
  readonly pid: number;
  readonly port: number;
  readonly dataDir: string;
  /** 这次的工作文件夹（填进“交代新任务”）：和数据目录、当安装位置的目录在同一个 out/tmp/ 下的目录里，脚本的 WS 就是它。 */
  readonly workspace: string;
  readonly origin: string;
  /** 登录地址（带 #login=）。只交给浏览器，不打印。 */
  loginUrl(): string;
  /** 1-4：强杀（SIGKILL），等进程真的退出。 */
  kill(): Promise<void>;
  /** 发 SIGTERM 优雅退出，STOP_TIMEOUT_MS 到点补 SIGKILL；返回退出码和补杀没有。删掉数据目录；beforeRemove 在进程退出后、删之前调（读它写下的日志）。 */
  stop(opts?: { beforeRemove?: (dataDir: string) => void }): Promise<StopResult>;
}

/** 停本机服务的结果：退出码（被信号杀掉的是 null），以及是不是到点补发了 SIGKILL。 */
export interface StopResult {
  readonly code: number | null;
  readonly forced: boolean;
}

/** SIGTERM 以后等多久再补发 SIGKILL：机器忙时本机服务收尾要几十秒，20 秒到点补杀会让退出码变成 null。 */
export const STOP_TIMEOUT_MS = 90_000;

/** 写进步骤和断言消息的一句；补杀了就写明“已补发 SIGKILL”。 */
export function describeStop(stopped: StopResult, timeoutMs = STOP_TIMEOUT_MS): string {
  return stopped.forced ? `SIGTERM 后 ${timeoutMs / 1000} 秒没退出，已补发 SIGKILL（退出码 ${String(stopped.code)}）` : `退出码 ${String(stopped.code)}`;
}

/** 对还在的子进程发 SIGTERM，timeoutMs 内没退出就补发 SIGKILL；等它真的退出。已经退出的直接给退出码。 */
export async function stopChild(child: ChildProcess, exited: Promise<number | null>, timeoutMs = STOP_TIMEOUT_MS): Promise<StopResult> {
  const gone = (): boolean => child.exitCode !== null || child.signalCode !== null;
  let forced = false;
  if (!gone()) child.kill('SIGTERM');
  const timer = setTimeout(() => {
    if (gone()) return;
    forced = true;
    child.kill('SIGKILL');
  }, timeoutMs);
  const code = await exited;
  clearTimeout(timer);
  return { code, forced };
}

/** 访问日志的一行（gateway 的 access-log.ts 写的 fields）；合并的行有 count，没有 credential。 */
export interface AccessLine { readonly route?: string; readonly path?: string; readonly status: number; readonly code?: string; readonly credential?: string; readonly count?: number }

/**
 * 读这次临时数据目录里本机服务的访问日志（<数据目录>/logs/service-*.log，11 第 2.4 节； 准许测试程序读自己建的临时数据目录，不含 secrets/）。
 * 只取访问日志那几个字段，不把原文打印出来。
*/
export function accessLines(dataDir: string): AccessLine[] {
  const dir = path.join(dataDir, 'logs');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.startsWith('service-') && name.endsWith('.log')).sort().flatMap((name) => (
    fs.readFileSync(path.join(dir, name), 'utf8').split('\n').flatMap((text) => {
      const line = accessOf(name, text);
      return line === undefined ? [] : [line];
    })
  ));
}

function accessOf(file: string, text: string): AccessLine | undefined {
  if (text.trim() === '') return undefined;
  const parsed = parseJsonObject(file, text);
  if (!parsed.ok) throw new Error(`${file} 里有一行不是 JSON 对象`);
  const record = parsed.doc.value;
  const fields = record['fields'];
  if (record['msg'] !== 'access' || !isRecord(fields) || typeof fields['status'] !== 'number') return undefined;
  const line: { -readonly [K in keyof AccessLine]: AccessLine[K] } = { status: fields['status'] };
  for (const key of ['route', 'path', 'code', 'credential'] as const) {
    const value = fields[key];
    if (typeof value === 'string') line[key] = value;
  }
  if (typeof fields['count'] === 'number') line.count = fields['count'];
  return line;
}

export interface UiServiceOptions {
  /** 起之前对数据目录做的事（ST-1.9 改权限）。 */
  readonly prepare?: (dataDir: string) => void;
  readonly uiDir?: string;
  /**
   * 按 fixtures/scripts/<script>.script.json 回话的假模型（K 的 dev:service --model-script：起来后把脚本的第一个模型存成服务商、设成默认）。
   * 工作文件夹作为 WS 交给脚本，scriptVars 给别的变量。
   */
  readonly script?: string;
  readonly scriptVars?: Readonly<Record<string, string>>;
  /** 接着用这个目录（1-8 用同一个数据目录重开）：停的时候不删，由调用方删。不给就在 out/tmp/<运行号>/ 下新建一个，停的时候删。 */
  readonly dir?: string;
}

const START_TIMEOUT_MS = 60_000;

export async function startUiService(label: string, opts: UiServiceOptions = {}): Promise<UiService> {
  const uiDir = opts.uiDir ?? UI_DIST;
  if (!fs.existsSync(path.join(uiDir, 'index.html'))) throw new Error(`界面产物 ${uiDir} 不在：先 npm run build:ui`);
  const base = opts.dir ?? tempDir(`ui-${label}`);
  const [dataDir, workspace, appRoot] = ['data', 'ws', 'app'].map((name) => path.join(base, name)) as [string, string, string];
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  for (const dir of [workspace, appRoot]) fs.mkdirSync(dir, { recursive: true });
  opts.prepare?.(dataDir);
  // 安装位置另给 out/tmp/ 下的一个空目录：判定把安装位置当产品自己的目录不许写，默认的仓库根把 out/tmp/ 下的工作文件夹也圈了进去。
  const scriptArgs = opts.script === undefined ? [] : [
    '--model-script', opts.script, ...Object.entries({ WS: workspace, ...opts.scriptVars }).flatMap(([name, value]) => ['--script-var', `${name}=${value}`]),
  ];
  const args = [
    ...NODE_REQUIRED_ARGS, path.join(repoRoot, 'tools', 'dist', 'dev-service.js'), '--data-dir', dataDir, '--ui-dir', uiDir, '--app-root', appRoot, ...scriptArgs,
  ];
  const child: ChildProcessWithoutNullStreams = processRegistry.add(spawn(process.execPath, args, { cwd: repoRoot, stdio: ['pipe', 'pipe', 'pipe'] }), `dev-service（${label}）`);
  if (child.pid === undefined) throw new Error('本机服务没有起来：拿不到进程号');
  const pid = child.pid;
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });
  const exited = new Promise<number | null>((resolve) => { child.once('exit', (code) => resolve(code)); });
  const gone = (): boolean => child.exitCode !== null || child.signalCode !== null;
  const ready = new Promise<{ port: number; loginUrl: string }>((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`本机服务 ${START_TIMEOUT_MS / 1000} 秒内没有发 ready：${scrub(stderr.slice(-300))}`)), START_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const parsed = parseServiceToShellLine(line);
        if (!parsed.ok) continue;
        if (parsed.value.type === 'failed') { clearTimeout(timer); reject(new Error(`本机服务启动失败：${scrub(parsed.value.message)}`)); return; }
        if (parsed.value.type !== 'ready') continue;
        clearTimeout(timer);
        const url = parsed.value.loginUrl;
        if (url === undefined || !url.startsWith('http://127.0.0.1:')) reject(new Error('ready 里没有回环的登录地址'));
        else resolve({ port: parsed.value.port, loginUrl: url });
      }
    });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`本机服务在 ready 之前退出了（${String(code)}）：${scrub(stderr.slice(-300))}`)); });
  });
  const remove = (): void => {
    if (opts.dir === undefined) fs.rmSync(base, { recursive: true, force: true });
  };
  const stop = async (stopOpts: { beforeRemove?: (dataDir: string) => void } = {}): Promise<StopResult> => {
    const stopped = await stopChild(child, exited);
    try {
      stopOpts.beforeRemove?.(dataDir);
    } finally {
      remove();
    }
    return stopped;
  };
  let up: { port: number; loginUrl: string };
  try {
    up = await ready;
  } catch (error) {
    // 预期失败：起不来；收掉自己起的进程再报。
    await stop();
    throw error;
  }
  return {
    pid, port: up.port, dataDir, workspace, origin: `http://127.0.0.1:${up.port}`,
    loginUrl: () => up.loginUrl,
    async kill() {
      if (!gone()) child.kill('SIGKILL');
      await exited;
    },
    stop,
  };
}
