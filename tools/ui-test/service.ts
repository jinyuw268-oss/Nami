// The UI tested for the service: individual running mode dev:service (08 Section 9.4) Data catalogue in out/tmp/< Run-in > /, only 127.0.0.1 tied to a real construct of interfaces
// (packages/ui/dist-web First build:ui). login code is only available in the program: no printout, no log and report; all errors in reporting are erased (scrub).
// The process number is only for the rest of us: stop Let's go.SIGTERM We haven't quit the re-offer yet.SIGKILL The government has also been able to provide information on the situation in the country.kill Let's go.SIGKILL (One-four killing); both waiting for it to quit; registered in.processRegistry.
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { NODE_REQUIRED_ARGS, parseServiceToShellLine } from '@product/protocol';
import { processRegistry, tempDir } from '@product/testkit';
import { repoRoot } from '../check/lib/files.js';
import { isRecord, parseJsonObject } from '../check/lib/json.js';

export const UI_DIST = path.join(repoRoot, 'packages', 'ui', 'dist-web');

/** Remove the login code, the clips and message signs from the address, and then print or throw them wrong.*/
export function scrub(text: string): string {
  return text.replace(/lgc_[A-Za-z0-9_-]+/g, 'lgc_…').replace(/#login=[^\s"']*/g, '#login=…').replace(/ses_[A-Za-z0-9_-]+/g, 'ses_…');
}

export interface UiService {
  readonly pid: number;
  readonly port: number;
  readonly dataDir: string;
  /** This work folder (fill "New Job"): and the data directory, when the directory is in the same location out/tmp/In the directory below, the script.WS That's it.*/
  readonly workspace: string;
  readonly origin: string;
  /** Login Address (with #login=. Only to browser, not to print.*/
  loginUrl(): string;
  /** 1-4: Strong killing (SIGKILL♪ When the process really quits ♪*/
  kill(): Promise<void>;
  /** Let's go.SIGTERM The government is not willing to take the initiative.STOP_TIMEOUT_MS To fill in the point.SIGKILL; returns exit codes and by-elections without... deleting the data catalogue; beforeRemove After the process exits, delete before debugging.*/
  stop(opts?: { beforeRemove?: (dataDir: string) => void }): Promise<StopResult>;
}

/** The result of the stop-of-service: exit code.null And if it's time to re-issue.SIGKILL. */
export interface StopResult {
  readonly code: number | null;
  readonly forced: boolean;
}

/** SIGTERM How long will it take to re-issue?SIGKILL: The machine closes down in seconds when it's busy, 20 seconds to a point to kill it will turn exit code into null. */
export const STOP_TIMEOUT_MS = 90_000;

/** "Step and adjective": "Stick and kill, "supplied."SIGKILL". */
export function describeStop(stopped: StopResult, timeoutMs = STOP_TIMEOUT_MS): string {
  return stopped.forced ? `SIGTERM 后 ${timeoutMs / 1000} 秒没退出，已补发 SIGKILL（退出码 ${String(stopped.code)}）` : `退出码 ${String(stopped.code)}`;
}

/** Yeah, it's still in the subprocess.SIGTERM, timeoutMs You're not leaving, you're re-offending.SIGKILL- When it's out... - It's out of direct to the exit code.*/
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

/** Visit a line of the log (in the case of the log)gateway It's...access-log.ts It's written.fields;mergered lines count No, I don't.credential. */
export interface AccessLine { readonly route?: string; readonly path?: string; readonly status: number; readonly code?: string; readonly credential?: string; readonly count?: number }

/**
 * Read the access logs (<DataBook>)/logs/service-*.log Section 2.4; allowed testing procedures to read their own provisional data catalogues, excluding secrets/).
 * Just get the logs, not print them out.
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
  /** The first thing about the data catalogue (the first time I did it)ST-1.9 Change of permission)*/
  readonly prepare?: (dataDir: string) => void;
  readonly uiDir?: string;
  /**
   * Press fixtures/scripts/<script>.script.json Fake model for answering calls (in English)K It's...dev:service --model-script: Up, store the first model of the script as a service provider and set it as default.
   * _Other Organiser WS Hand over the script.scriptVars Give another variable.
   */
  readonly script?: string;
  readonly scriptVars?: Readonly<Record<string, string>>;
  /** Then reset the directory with the same data directory (1-8): not delete it when it stops, by the caller. Not right here.out/tmp/< Run-#/ New one, delete when stopped. >*/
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
  // Installed to a different location out/tmp/The next empty directory: determines that the installation location is not to be written as the product's own directory, the default repository root out/tmp/The work folders are in the loop.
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
    // Expected failure: no ups and downs, no backs.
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
