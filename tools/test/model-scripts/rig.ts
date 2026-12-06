// Test Device for Fake Model Script: Real Tool Definition (exec The first tool, runtime The actual flow line, the rules.policy It's...decide),
// Use ScriptedModel Choose the wheel itself, call out the tools, hand over each call to the waterline and feed the success or failure back to the next request.
// The answer is always "the user refuses" when the question is decided, so that the script can go on; the sandbox intercept is always released and the decision to run again is good (Section 9.1; 05); ST-1.6).
// It depends on the approval request itself (how it is written) and the real approval engine (the "A" engine).engine The question is, "The user refuses to answer."
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AgentSpec, ApprovalOutcome, Clock, IdGenerator, Interception, Journal, Judgement, Logger, ModelMessage, ModelRequest, PolicyEngine, PolicyInput,
  PolicyVerdict, PolicyView, SecretRedactor, Tool, ToolExecContext, ToolOutcome, ToolProvider, ToolsetContext,
} from '@product/contracts';
import { FsToolProvider, LocalFs, type ToolDeps } from '@product/exec';
import { createPolicyEngine, decide } from '@product/policy';
import { createWorldProjection, type Projected, type WorldState } from '@product/projection';
import {
  coreEventCatalog, json, parseJson, type ApprovalMode, type ToolCallFacts, type EventEnvelope, type ModelCallId, type ToolCallId,
} from '@product/protocol';
import { collabToolProvider, RuntimeToolPipeline, RuntimeToolRegistry, type SettledCall } from '@product/runtime';
import { FakeClock, FakeSandboxLauncher, FakeToolProvider, MemoryBlobs, MemoryJournal, ScriptedModel, SeededIds, scriptedTarget, tempDir, type ModelScript } from '@product/testkit';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** Several positions running at once, both.out/tmp/Down (%1)CR-15). */
export interface Dirs { base: string; workspace: string; data: string; app: string; home: string; scratch: string }

export function makeDirs(label: string): Dirs {
  const base = tempDir(label);
  const dirs = { base, workspace: path.join(base, 'ws'), data: path.join(base, 'data'), app: path.join(base, 'app'), home: path.join(base, 'home'), scratch: path.join(base, 'scratch') };
  for (const dir of [dirs.workspace, dirs.data, dirs.app, dirs.home, dirs.scratch]) fs.mkdirSync(dir, { recursive: true });
  return dirs;
}

export const removeDirs = (dirs: Dirs): void => fs.rmSync(dirs.base, { recursive: true, force: true });

const AGENT: AgentSpec = {
  agentId: 'agt_01JD0000000000000000000001', name: '整理员', role: { title: '整理员', duties: '整理文件' },
  modelRef: { providerId: 'scripted', modelId: 'solo' }, avatarRef: 'builtin.default', avatarPinned: false, origin: 'builtin',
  layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin',
  permissionCeiling: { maxMode: 'full_access', layers: ['fs'], apps: 'any', mcpServers: 'any' },
};
const ASSIGNMENT = 'asg_01JD0000000000000000000001';
const ROOT_TASK = 'tsk_01JD0000000000000000000001';

const SILENT: Logger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

function toolsetContext(dirs: Dirs): ToolsetContext {
  return {
    agent: AGENT, assignment: { assignmentId: ASSIGNMENT, purpose: 'work', role: 'solo' }, layers: ['fs'], workspace: dirs.workspace,
    model: {
      contextWindow: 128_000, maxOutputTokens: 8192, input: { images: false }, tools: { supported: true, parallel: true, choice: true },
      reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null },
      params: { temperature: true, topP: true, stop: true }, caching: null, streamUsage: null,
    },
  };
}

/** exec The tools are used only for definition (parameter verification, fact, summary); LocalFs No transfer. Double-starter under.*/
function fsProvider(dirs: Dirs): FsToolProvider {
  const clock = new FakeClock();
  const deps: ToolDeps = {
    boundaryFor: () => Promise.reject(new Error('替身执行不取边界')), agentHints: [],
    reportDenials: () => Promise.reject(new Error('替身执行不报拦截')), clock,
  };
  const local = new LocalFs({
    launcher: new FakeSandboxLauncher(), blobs: new MemoryBlobs(), clock, ids: new SeededIds({ seed: 3, clock }), tempRoot: dirs.scratch,
    machine: { home: dirs.home, dataDir: dirs.data, appRoot: dirs.app }, baseEnv: () => new Map(), snapshotFile: () => undefined,
    policy: { policyFor: () => Promise.reject(new Error('替身执行不取沙箱策略')) },
    manifest: {
      manifestVersion: 1, os: { family: 'demo', displayName: 'Demo OS' }, runtime: { node: 'runtime/node/bin/node', service: 'runtime/service/service.mjs' },
      helper: { executable: 'helpers/product-helper', route: 'A', standaloneRoute: 'A', permissionsHolder: '本产品', selfAppIds: [] },
      shell: { program: 'sh', args: ['-c'], envProbeArgs: [], snapshotArgs: [], snapshotLoad: '', kind: 'posix', displayName: 'sh' },
      env: { drop: [], set: {}, cacheVars: {} },
      policy: { commandRules: [], credentialPaths: [], systemConfigPaths: [], appCatalog: [], safeShortcuts: [] },
      sandbox: { sensitiveReadDeny: [], tempWritable: [], runtimeReadRoots: [], systemWriteProtected: [], denialPatterns: [], detection: ['inferred'], loopback: 'proxy_only' },
      browser: { channel: 'chrome', installHelpUrl: 'https://example.com/chrome', cftAllowed: false },
      desktop: { available: false, permissions: [], settingsUrls: {}, shortcutModifier: 'Meta', agentHints: [] },
    },
    reporter: { started: () => undefined, exited: () => undefined },
  });
  return new FsToolProvider(deps, local);
}

/** Phase 1 One on a single. Agent All tools you get, you get them.run For the double.*/
function stubbedProviders(dirs: Dirs, run: (tool: Tool, args: unknown, ctx: ToolExecContext) => Promise<ToolOutcome>): ToolProvider[] {
  const stub = (inner: ToolProvider): ToolProvider => ({
    id: inner.id,
    toolsFor: async (ctx) => (await inner.toolsFor(ctx)).map((tool): Tool => {
      const { boundary: _real, ...rest } = tool;
      return { ...rest, execute: (args, ctx2) => run(tool, args, ctx2) };
    }),
  });
  return [stub(fsProvider(dirs)), stub(collabToolProvider()), stub(new FakeToolProvider())];
}

/** Tool registry: every tool name in the script must be here (with 1-8 scenes)test_gate). */
export async function stage1Toolset(dirs: Dirs): Promise<Tool[]> {
  const registry = new RuntimeToolRegistry({ log: SILENT });
  for (const p of stubbedProviders(dirs, () => Promise.reject(new Error('只看定义，不执行')))) registry.register(p);
  return registry.toolsetFor(toolsetContext(dirs));
}

/** 05 The default value for Section 14 for the example, the location is replaced by the directory where this operation is being conducted.*/
export function policyView(dirs: Dirs, mode: ApprovalMode): PolicyView {
  return {
    mode, ceiling: AGENT.permissionCeiling, grants: [], onceApprovals: [], workspace: dirs.workspace, scratch: dirs.scratch,
    platform: { commandRules: [], credentialPaths: [], systemConfigPaths: [], appCatalog: [], safeShortcuts: [] },
    settings: {
      timeouts: { reviewerMs: 60_000 }, pauseOnUserInput: true, reviewer: { enabled: false },
      hardening: { fullAccessExpiry: false, phoneLowRiskOnly: false }, readOnlyPluginTools: [],
    },
    machine: { home: dirs.home, dataDir: dirs.data, appRoot: dirs.app, systemWriteProtected: [], tempWritable: [], selfAppIds: [] },
    netAllowAll: false, productEndpoints: [],
  };
}

export interface Judged { tool: string; decision: PolicyVerdict['decision']; category: PolicyVerdict['category']; rule: PolicyVerdict['rule']; retry: boolean }

export interface DriveResult {
  /** Every tool that the model sends out (the time of rerun outside the sandbox), in order.*/
  calls: string[];
  judged: Judged[];
  settled: SettledCall[];
  events: EventEnvelope[];
  /** Give it to the double for call.*/
  executed: string[];
}

export interface DriveOptions {
  modelId: string; userText: string; mode: ApprovalMode; dirs: Dirs;
  redactor: SecretRedactor;
  /** This execution is to be stopped by the system sandbox (for the first time only), whether to read or write, or where; and the one that was taken when reading "where the sandbox is not readable".*/
  sandboxDenies?: (tool: string, args: unknown) => { op: 'read' | 'write'; target: string; denyReadEntry?: string } | undefined;
  maxSteps?: number;
  /** Use a real approval engine (%2)policy It's...createPolicyEngine- I'm not sure.mode No, I'm fine.*/
  engine?: true;
}

const ENDING_TOOLS: ReadonlySet<string> = new Set(['deliver', 'complete', 'fail']);
const USER = { kind: 'user' } as const;
const POLICY_SOURCE = { plugin: 'builtin.policy', version: '0.0.0' } as const;

type WorldJournal = MemoryJournal<Projected<WorldState>>;

/** The event cap of the engine.builtin.policy The source, the creator of the catalogue, checks (the kernels are also covered by each plugin).*/
function asPolicy(journal: WorldJournal): Journal<Projected<WorldState>> {
  return {
    append: (drafts, opts) => journal.appendAs(POLICY_SOURCE, drafts, opts), read: (q) => journal.read(q), get: (seqs) => journal.get(seqs),
    head: () => journal.head(), view: () => journal.view(), snapshot: (at) => journal.snapshot(at), subscribe: (after, sink) => journal.subscribe(after, sink),
    blobs: journal.blobs,
  };
}

/** Really approving engines; on the spot, the user refuses to answer, so the script can go on (agreement with the double).*/
function realPolicy(journal: WorldJournal, dirs: Dirs, ids: IdGenerator, clock: Clock, judged: Judged[]): Pick<PolicyEngine, 'judge' | 'intercept'> {
  const { mode: _mode, ceiling, grants: _grants, onceApprovals: _once, settings: _settings, ...base } = policyView(dirs, 'workspace_auto');
  const engine = createPolicyEngine({ journal: asPolicy(journal), ids, clock, base: () => base, agents: { ceiling: () => ceiling, lead: () => undefined } });
  const answered = async (tool: string, retry: boolean, j: Judgement): Promise<Judgement> => {
    judged.push({ tool, decision: j.verdict.decision, category: j.verdict.category, rule: j.verdict.rule, retry });
    if (j.approvalId !== undefined && j.outcome !== undefined) await engine.queue.answer(j.approvalId, { kind: 'deny' }, USER);
    return j;
  };
  return {
    judge: async (input) => {
      const subject = input.subject;
      return answered(subject.kind === 'tool_call' ? subject.tool : subject.kind, subject.kind === 'tool_call' && subject.retryOf !== undefined, await engine.judge(input));
    },
    intercept: async (rec) => answered('interception', false, await engine.intercept(rec)),
  };
}

/** Run one single job on the script.Agent, until the model returns only text, transfers or abandons tools, or runs out maxSteps. */
export async function drive(script: ModelScript, opts: DriveOptions): Promise<DriveResult> {
  const clock = new FakeClock(script.clock.startAt);
  const ids = new SeededIds({ seed: script.ids.seed, clock });
  const journal: WorldJournal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.runtime', version: '0.0.0' }, projection: createWorldProjection(),
  });
  const result: DriveResult = { calls: [], judged: [], settled: [], events: [], executed: [] };
  const view = policyView(opts.dirs, opts.mode);
  const deniedOnce = new Set<string>();
  const run = async (tool: Tool, args: unknown, ctx: ToolExecContext): Promise<ToolOutcome> => {
    result.executed.push(tool.name);
    const key = `${tool.name}\0${JSON.stringify(args)}`;
    const denial = opts.sandboxDenies?.(tool.name, args);
    if (denial !== undefined && !deniedOnce.has(key)) {
      deniedOnce.add(key);
      const [denied] = await journal.appendAs({ plugin: 'builtin.exec', version: '0.0.0' }, [{
        type: 'sandbox.denied', provenance: 'observed', actor: { kind: 'system', module: 'exec' }, scope: { rootTaskId: ROOT_TASK, agentId: AGENT.agentId },
        data: {
          denialId: ids.next('dny'), subject: { kind: 'tool_call', toolCallId: ctx.toolCallId, agentId: AGENT.agentId }, op: denial.op, target: denial.target, detectedBy: 'os_report',
          held: false, ...(denial.denyReadEntry === undefined ? {} : { denyReadEntry: denial.denyReadEntry }),
        },
      }]);
      if (denied === undefined) throw new Error('sandbox.denied 没写进去');
      return { ok: false, exitCode: 1, content: [{ kind: 'text', text: 'Operation not permitted' }], effectsComplete: true, sandboxDenied: [denied.seq] };
    }
    return { ok: true, content: [{ kind: 'text', text: `（替身执行了 ${tool.name}）` }], effectsComplete: true };
  };
  const registry = new RuntimeToolRegistry({ log: SILENT });
  for (const p of stubbedProviders(opts.dirs, run)) registry.register(p);
  const toolset = await registry.toolsetFor(toolsetContext(opts.dirs));
  const answered = (decision: ApprovalOutcome['decision']): Promise<ApprovalOutcome> => Promise.resolve({ decision, resolvedSeq: journal.head(), agentText: '用户拒绝了' });
  const asked = new Map<string, { tool: string; facts: ToolCallFacts; argsHash: string }>();
  const policy = {
    judge: (input: PolicyInput): Promise<Judgement> => {
      const verdict = decide(input, view);
      const subject = input.subject;
      if (subject.kind === 'tool_call') asked.set(subject.toolCallId, { tool: subject.tool, facts: subject.facts, argsHash: subject.argsHash });
      result.judged.push({
        tool: subject.kind === 'tool_call' ? subject.tool : subject.kind, decision: verdict.decision, category: verdict.category, rule: verdict.rule,
        retry: subject.kind === 'tool_call' && subject.retryOf !== undefined,
      });
      const asks = verdict.decision === 'ask' || verdict.decision === 'handover';
      return Promise.resolve({ verdict, decidedSeq: journal.head(), ...(asks ? { approvalId: ids.next('apr'), outcome: answered('denied') } : {}) });
    },
    intercept: (rec: Interception): Promise<Judgement> => {
      const call = rec.kind === 'sandbox' && rec.denial.subject.kind === 'tool_call' ? asked.get(rec.denial.subject.toolCallId) : undefined;
      return policy.judge({
        agentId: AGENT.agentId, rootTaskId: ROOT_TASK, assignmentId: ASSIGNMENT,
        subject: { kind: 'interception', record: rec, ...(call === undefined ? {} : { call }) },
      });
    },
  };
  const pipeline = new RuntimeToolPipeline({
    journal, policy: opts.engine === true ? realPolicy(journal, opts.dirs, ids, clock, result.judged) : policy, redactor: opts.redactor, clock, ids, log: SILENT,
    providerOf: (tool) => registry.providerOf(tool), onSettled: (call) => result.settled.push(call),
  });
  const model = new ScriptedModel(script);
  const target = scriptedTarget(script, opts.modelId);
  const manifest = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  const messages: ModelMessage[] = [{ role: 'user', content: [{ type: 'text', text: opts.userText }] }];
  const tools = toolset.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
  const signal = new AbortController().signal;
  for (let step = 0; step < (opts.maxSteps ?? 20); step += 1) {
    const req: ModelRequest = {
      model: { providerId: 'scripted', modelId: opts.modelId }, messages: [...messages], tools,
      meta: {
        purpose: 'step', scope: { agentId: AGENT.agentId, assignmentId: ASSIGNMENT, rootTaskId: ROOT_TASK }, actor: { kind: 'agent', agentId: AGENT.agentId },
        manifest, includes: { instructions: [], messages: [], reports: [], notices: [] },
      },
    };
    const calls: { name: string; providerCallId: string; text: string }[] = [];
    for await (const ev of model.stream(req, target, { signal, clock: { sleep: () => Promise.resolve() } })) {
      if (ev.t === 'tool_start') calls.push({ name: ev.name, providerCallId: ev.providerCallId ?? `p${String(calls.length)}`, text: '' });
      else if (ev.t === 'tool_args') {
        const last = calls.at(-1);
        if (last !== undefined) last.text += ev.text;
      }
    }
    if (calls.length === 0) break;
    const batch = calls.map((c) => {
      const parsed = parseJson(c.text, json());
      if (!parsed.ok) throw new Error(`第 ${step + 1} 步 ${c.name} 的参数不是 JSON`);
      return { toolCallId: ids.next('tcl'), name: c.name, args: parsed.value, providerCallId: c.providerCallId };
    });
    result.calls.push(...batch.map((c) => c.name));
    const before = result.settled.length;
    const modelCallId: ModelCallId = ids.next('mdl');
    const parts = await pipeline.run({ modelCallId, calls: batch.map(({ toolCallId, name, args }) => ({ toolCallId, name, args })) }, {
      agent: AGENT, assignmentId: ASSIGNMENT, rootTaskId: ROOT_TASK, tools: toolset, signal, workspace: opts.dirs.workspace, layers: ['fs'],
    });
    const settled = result.settled.slice(before);
    const own = new Set(batch.map((c) => c.toolCallId));
    // The one that ran out of the sandbox.toolCallId Call back and fill it in.
    const okOf = (c: { toolCallId: ToolCallId; name: string }): boolean =>
      (settled.find((s) => !own.has(s.toolCallId) && s.tool === c.name) ?? settled.find((s) => s.toolCallId === c.toolCallId))?.status === 'ok';
    messages.push({ role: 'assistant', content: batch.map((c) => ({ type: 'tool_call', toolCallId: c.toolCallId, providerCallId: c.providerCallId, name: c.name, args: c.args })) });
    messages.push({
      role: 'tool',
      content: batch.map((c, i) => ({
        type: 'tool_result', toolCallId: c.toolCallId, providerCallId: c.providerCallId,
        content: (parts[i] ?? []).flatMap((p) => (p.kind === 'text' ? [{ type: 'text' as const, text: p.text }] : [])),
        isError: !okOf(c),
      })),
    });
    if (batch.some((c) => ENDING_TOOLS.has(c.name))) break;
  }
  for await (const e of journal.read({})) result.events.push(e);
  if (model.violations.length > 0) throw new Error(`脚本断言失败：${model.violations.join('；')}`);
  return result;
}

export const typesOf = (events: readonly EventEnvelope[]): string[] => events.map((e) => e.type);

export function dataField(e: EventEnvelope | undefined, key: string): unknown {
  if (e === undefined || typeof e.data !== 'object' || e.data === null) return undefined;
  return Reflect.get(e.data, key);
}
