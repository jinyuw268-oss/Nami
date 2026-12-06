// FakeSubAgentProvider (11 Section 5.4; 04b Section 8: Press ProviderScript (a) Running steps; visibility Constant opaque;only contracts Write.
import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentRun, AssignmentJob, Clock, PauseReason, RunInput, StopOutcome, StopReason, SubAgentHost, SubAgentProvider, SubAgentProviderInfo,
} from '@product/contracts';

export type ProviderStep =
  | { waitMs: number }
  | { progress: string; stage?: string }
  | { writeFile: { path: string; content: string } }
  | { sendMessage: { to: 'supervisor' | string; kind: 'notice' | 'question'; body: string } }
  | { complete: { outputs: string[] } }
  | { fail: { error: string } };

export interface ProviderJob {
  visibility: 'opaque';
  onStop: 'end_immediately';
  steps: ProviderStep[];
}

export interface ProviderScript {
  format: 1;
  name: string;
  /** Key: Title of the programme item or itemId;for matching order see pickJob. */
  jobs: Record<string, ProviderJob>;
}

export interface FakeSubAgentOptions {
  id?: string;
  clock?: Clock;
  displayName?: string;
}

/** Only regular strings Agent name/post;model text fields are not unread (CR-12). */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isStep(raw: unknown): raw is ProviderStep {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const keys = Object.keys(raw);
  if (keys.length === 0) return false;
  if ('waitMs' in raw) return typeof (raw as { waitMs: unknown }).waitMs === 'number';
  if ('progress' in raw) return typeof (raw as { progress: unknown }).progress === 'string';
  if ('writeFile' in raw) {
    const w = (raw as { writeFile: unknown }).writeFile;
    return w !== null && typeof w === 'object' && typeof (w as { path: unknown }).path === 'string' && typeof (w as { content: unknown }).content === 'string';
  }
  if ('sendMessage' in raw) {
    const s = (raw as { sendMessage: unknown }).sendMessage;
    return s !== null && typeof s === 'object'
      && typeof (s as { to: unknown }).to === 'string'
      && ((s as { kind: unknown }).kind === 'notice' || (s as { kind: unknown }).kind === 'question')
      && typeof (s as { body: unknown }).body === 'string';
  }
  if ('complete' in raw) {
    const c = (raw as { complete: unknown }).complete;
    return c !== null && typeof c === 'object' && Array.isArray((c as { outputs: unknown }).outputs);
  }
  if ('fail' in raw) {
    const f = (raw as { fail: unknown }).fail;
    return f !== null && typeof f === 'object' && typeof (f as { error: unknown }).error === 'string';
  }
  return false;
}

/** From JSON Check the script.*/
export function loadProviderScript(raw: unknown): ProviderScript {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('提供者脚本要是对象');
  const obj = raw as Record<string, unknown>;
  if (obj['format'] !== 1) throw new Error('提供者脚本 format 要是 1');
  if (typeof obj['name'] !== 'string') throw new Error('提供者脚本要有 name');
  if (obj['jobs'] === null || typeof obj['jobs'] !== 'object' || Array.isArray(obj['jobs'])) throw new Error('提供者脚本要有 jobs 对象');
  const jobs: Record<string, ProviderJob> = {};
  for (const [key, jobRaw] of Object.entries(obj['jobs'] as Record<string, unknown>)) {
    if (jobRaw === null || typeof jobRaw !== 'object' || Array.isArray(jobRaw)) throw new Error(`jobs.${key} 要是对象`);
    const job = jobRaw as Record<string, unknown>;
    if (job['visibility'] !== 'opaque') throw new Error(`jobs.${key}.visibility 要是 opaque`);
    if (job['onStop'] !== 'end_immediately') throw new Error(`jobs.${key}.onStop 要是 end_immediately`);
    if (!Array.isArray(job['steps'])) throw new Error(`jobs.${key}.steps 要是数组`);
    const steps: ProviderStep[] = [];
    for (const [i, step] of job['steps'].entries()) {
      if (!isStep(step)) throw new Error(`jobs.${key}.steps[${i}] 形状不对`);
      steps.push(step);
    }
    jobs[key] = { visibility: 'opaque', onStop: 'end_immediately', steps };
  }
  return { format: 1, name: obj['name'], jobs };
}

/**planItemId → agent.name → role.title♪ The only one ♪job. */
function pickJob(script: ProviderScript, job: AssignmentJob): ProviderJob {
  const name = textOf(job.agent.name);
  const title = textOf(job.agent.role.title);
  const itemId = typeof job.planItemId === 'string' ? job.planItemId : '';
  const found = (itemId !== '' ? script.jobs[itemId] : undefined) ?? script.jobs[name] ?? script.jobs[title];
  if (found !== undefined) return found;
  const keys = Object.keys(script.jobs);
  const onlyKey = keys.length === 1 ? keys[0] : undefined;
  if (onlyKey !== undefined) {
    const only = script.jobs[onlyKey];
    if (only !== undefined) return only;
  }
  throw new Error(`提供者脚本 ${script.name} 里没有与 itemId「${itemId || '（无）'}」或 Agent「${name}」匹配的 job`);
}

type RunEnd = { outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted' };

class FakeRun implements AgentRun {
  readonly done: Promise<RunEnd>;
  #finish: ((end: RunEnd) => void) | undefined;
  #finished = false;
  readonly #stopHost: AbortController;

  constructor(stopHost: AbortController) {
    this.#stopHost = stopHost;
    this.done = new Promise((resolve) => { this.#finish = resolve; });
  }

  notify(_input: RunInput): void { /* No double reading input*/ }
  pause(_reason: PauseReason): Promise<void> { return Promise.resolve(); }
  resume(): void { /* The double doesn't pause.*/ }
  async stop(_reason: StopReason): Promise<StopOutcome> {
    this.cancel();
    return { tools: [] };
  }

  complete(): void { this.#settle('completed'); }
  fail(): void { this.#settle('failed'); }
  cancel(): void {
    if (!this.#stopHost.signal.aborted) this.#stopHost.abort();
    this.#settle('cancelled');
  }

  get finished(): boolean { return this.#finished; }

  #settle(outcome: RunEnd['outcome']): void {
    if (this.#finished) return;
    this.#finished = true;
    this.#finish?.({ outcome });
  }
}

export class FakeSubAgentProvider implements SubAgentProvider {
  readonly id: string;
  readonly info: SubAgentProviderInfo;
  readonly #script: ProviderScript;
  readonly #clock: Clock | undefined;

  constructor(script: ProviderScript, opts: FakeSubAgentOptions = {}) {
    if (script.format !== 1) throw new Error('提供者脚本 format 要是 1');
    this.id = opts.id ?? 'fake';
    this.#script = script;
    this.#clock = opts.clock;
    this.info = {
      displayName: opts.displayName ?? '替身外部 Agent',
      visibility: 'opaque',
      supports: { instructions: false, messages: true, stop: 'immediate', takeover: false, resume: false },
      layers: ['fs'],
    };
  }

  start(job: AssignmentJob, host: SubAgentHost): AgentRun {
    const providerJob = pickJob(this.#script, job);
    const localStop = new AbortController();
    const run = new FakeRun(localStop);
    const signal = host.signal;
    const onHostAbort = (): void => { run.cancel(); };
    if (signal.aborted) {
      run.cancel();
      return run;
    }
    signal.addEventListener('abort', onHostAbort, { once: true });
    // Different: step running backstage, call the equation run.done / stop When it's over.
    void this.#play(providerJob, job, host, run, localStop.signal).finally(() => {
      signal.removeEventListener('abort', onHostAbort);
    });
    return run;
  }

  async #play(providerJob: ProviderJob, job: AssignmentJob, host: SubAgentHost, run: FakeRun, local: AbortSignal): Promise<void> {
    const aborted = (): boolean => local.aborted || host.signal.aborted || run.finished;
    try {
      for (const step of providerJob.steps) {
        if (aborted()) {
          run.cancel();
          return;
        }
        if ('waitMs' in step) {
          if (this.#clock === undefined) throw new Error('脚本带 waitMs 时要注入 Clock');
          await this.#clock.sleep(step.waitMs, local);
          continue;
        }
        if ('progress' in step) {
          await host.progress({ text: step.progress, ...(step.stage === undefined ? {} : { stage: step.stage }) });
          continue;
        }
        if ('writeFile' in step) {
          const target = path.resolve(job.workspace, step.writeFile.path);
          if (!target.startsWith(path.resolve(job.workspace) + path.sep) && target !== path.resolve(job.workspace)) {
            throw new Error(`writeFile 路径越出工作文件夹：${step.writeFile.path}`);
          }
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, step.writeFile.content, 'utf8');
          continue;
        }
        if ('sendMessage' in step) {
          const { to, kind, body } = step.sendMessage;
          if (kind === 'question') await host.ask(to, kind, body);
          else await host.sendMessage(to, kind, body);
          continue;
        }
        if ('complete' in step) {
          const outputs = step.complete.outputs.map((p) => ({ kind: 'file' as const, path: p }));
          await host.complete(outputs, '完成');
          run.complete();
          return;
        }
        if ('fail' in step) {
          await host.fail(step.fail.error);
          run.fail();
          return;
        }
      }
      run.complete();
    } catch (error) {
      if (aborted()) {
        run.cancel();
        return;
      }
      throw error;
    }
  }
}
