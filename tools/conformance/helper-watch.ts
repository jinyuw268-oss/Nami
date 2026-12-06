// Permanent Log stream sandbox-watch Drivers (%2)06b Section 6.5: Raise it, when it's finished, and get it to standard output.WatchedDenial Stop it.
// Standard output only WatchedDenial;life cycle (ready, error) is a line on standard error JSON.
// The system's log stream is busy at the machine and it's lost in the other place when it's rejected.log stream I'm all lost. I'm not saying anything.
// So, "Wait."N"I can't tell from the second that I'm late and lost.fence Use a new marked rejection fence: the records from the same source come in sequence, the fence arrives, the previous one is either here or missing.
// The system log is only as good as possible; two methods to reduce loss are not registered:
// TODO (P1-19-2) sandbox-watch Two.log stream Recombining by record.
// TODO (P1-19-3) sandbox-watch Read it.log stream And the standard output is divided into two lines, with a line line line in between.
import { spawn, spawnSync, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { parseJsonObject, type JsonRecord } from '../check/lib/json.js';
import { trackPid } from '@product/testkit';
import { childPids, makeRunId, until } from './helper.js';

/** sandbox-watch I didn't give it up.log stream I'm not sure I'm going to be able to do this.code It's the exit code (69 = flow is not available, 06b Section 6.5.*/
export class WatchExited extends Error {
  readonly code: number | null;
  constructor(code: number | null, message: string) {
    super(message);
    this.code = code;
  }
}

export interface WatchHandle {
  pid: number;
  /** log stream Subprocess number: ready The line of business, or (not for all)ready) read from the schedule.*/
  logPid: number;
  records: JsonRecord[];
  stderrLines: string[];
  /** Wait.pick There's enough records to get elected.count Article, maximum ms ms;returns selected (perhaps not enough)*/
  waitFor(pick: (record: JsonRecord) => boolean, count: number, ms: number): Promise<JsonRecord[]>;
  /** Trigger a refusal with a new running number per 300 ms until read one of them; read back true, limitMs None of them read back.false. */
  fence(file: string, limitMs?: number): Promise<boolean>;
  /** Let's go.SIGTERM Wait till it quits, back to exit code.*/
  stop(): Promise<number | null>;
  exited: Promise<number | null>;
}

function lines(stream: Readable, onLine: (line: string) => void): void {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    buffer += chunk;
    let at = buffer.indexOf('\n');
    while (at >= 0) {
      onLine(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      at = buffer.indexOf('\n');
    }
  });
}

/** Unpackaged, direct sandbox-exec Read a rejected document, a rule-no.tag.file It's already there.*/
export function denyRead(tag: string, file: string): void {
  const profile = `(version 1)(allow default)(deny file-read-data (literal "${file}") (with message "${tag}"))`;
  spawnSync('sandbox-exec', ['-p', profile, 'cat', file], { stdio: 'ignore' });
}

function asRecord(where: string, line: string): JsonRecord | undefined {
  const parsed = parseJsonObject(where, line);
  return parsed.ok ? parsed.doc.value : undefined;
}

/**
 * awaitReady For real time.ready All right.sandbox-watch Self-checking does not wait until you are ready to exit by 69);
 * Just waiting for it to be fake.log stream Subprocesses (read from the schedule) stop from the pipe, regardless of the usage of the record: self-checking records will also be thrown out of the system.
 */
export async function startWatch(helper: string, awaitReady = true): Promise<WatchHandle> {
  const child: ChildProcessByStdio<null, Readable, Readable> = spawn(helper, ['sandbox-watch'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const records: JsonRecord[] = [];
  const stderrLines: string[] = [];
  const exited = new Promise<number | null>((resolve) => { child.once('exit', (code) => { resolve(code); }); });
  lines(child.stdout, (line) => {
    const record = asRecord('sandbox-watch stdout', line);
    if (record !== undefined) records.push(record);
  });
  const ready = new Promise<number>((resolve, reject) => {
    lines(child.stderr, (line) => {
      stderrLines.push(line);
      const event = asRecord('sandbox-watch stderr', line);
      if (awaitReady && event?.['watch'] === 'ready' && typeof event['logPid'] === 'number') resolve(event['logPid']);
    });
    // Not so much: just "not reported."ready Just quit. "As soon as possible."ready, exit code by exited Hand it over.
    void exited.then((code) => {
      reject(new WatchExited(code, `sandbox-watch 没报 ready 就退出了（退出码 ${String(code)}）：${stderrLines.join(' | ')}`));
    });
    if (!awaitReady) {
      // It's different: it turns it in, it doesn't. It's already rejected when it quits.
      void until(() => childPids(child.pid ?? 0).length > 0 || child.exitCode !== null).then((found) => {
        const [logPid] = childPids(child.pid ?? 0);
        if (found && logPid !== undefined) resolve(logPid);
        else reject(new Error(`sandbox-watch 没起 log stream：${stderrLines.join(' | ')}`));
      });
    }
  });
  let logPid: number;
  try {
    logPid = await ready;
    // When the test process is hard-on after Don't run.sandbox-watch Ignoring the end, the independent closing process learned from the broken pipeline and took the whole group away.log stream Also in the group.
    if ((child.pid ?? 0) > 1) await trackPid(child.pid ?? 0, 'sandbox-watch');
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
    throw error;
  }
  return {
    pid: child.pid ?? 0, logPid, records, stderrLines, exited,
    async waitFor(pick, count, ms) {
      for (let waited = 0; ; waited += 50) {
        const picked = records.filter(pick);
        if (picked.length >= count || waited >= ms) return picked;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
    async fence(file, limitMs = 60_000) {
      const tags = new Set<string>();
      const begun = Date.now();
      while (Date.now() - begun < limitMs) {
        const tag = makeRunId();
        tags.add(tag);
        denyRead(tag, file);
        for (let waited = 0; waited < 300; waited += 50) {
          if (records.some((record) => tags.has(String(record['runId'])))) return true;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      return false;
    },
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      return await exited;
    },
  };
}
