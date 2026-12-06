// Stage 2 Performance records of scenes (architect 2026-12-03): count only, no threshold set, no entry verify Not to accept.
// The time is right.tools/It's a wall clock. Check it out.Node Equals.node-version And then you're out of code 2 (same).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runApprovalsScenario } from '../accept/support/approvals-run.js';
import { runAskScenario } from '../accept/support/ask-run.js';
import { runCeilingScenario } from '../accept/support/ceiling-run.js';
import { runClaimScenario } from '../accept/support/claim-run.js';
import { runFailScenario } from '../accept/support/fail-run.js';
import { runGrantsScenario } from '../accept/support/grants-run.js';
import { runHandoffScenario } from '../accept/support/handoff-run.js';
import { runInstructScenario } from '../accept/support/instruct-run.js';
import { runModesScenario } from '../accept/support/modes-run.js';
import { runParallelScenario } from '../accept/support/parallel-run.js';
import { runPauseScenario } from '../accept/support/pause-run.js';
import { runPlanScenario } from '../accept/support/plan-run.js';
import { runProviderScenario } from '../accept/support/provider-run.js';
import { runReassignScenario } from '../accept/support/reassign-run.js';
import { runReturnScenario } from '../accept/support/return-run.js';
import { runStopScenario } from '../accept/support/stop-run.js';
import { runStopOneTask } from './2-stop-task.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export interface PerfRun {
  scenario: string;
  events: number;
  modelCalls: number;
  toolCalls: number;
  wallMs: number;
}

export interface PerfReport {
  node: string;
  commit: string;
  dirty: boolean;
  machineQuiet: boolean;
  runs: PerfRun[];
}

interface ScenarioRun { events: readonly { type: string }[] }

/** modelCalls / toolCalls Number call_started- The real start call... - The rejected, the unincorporated.*/
export function countCalls(events: readonly { type: string }[]): { events: number; modelCalls: number; toolCalls: number } {
  let modelCalls = 0;
  let toolCalls = 0;
  for (const event of events) {
    if (event.type === 'model.call_started') modelCalls += 1;
    else if (event.type === 'tool.call_started') toolCalls += 1;
  }
  return { events: events.length, modelCalls, toolCalls };
}

/** It's working.Node And...node-version Notes in case of inconsistency; no consistency.*/
export function nodeMismatch(actual: string, pinned: string): string | undefined {
  const version = actual.startsWith('v') ? actual.slice(1) : actual;
  return version === pinned ? undefined : `Node ${actual} 不是 .node-version 的 ${pinned}`;
}

function pinnedNode(root: string): string {
  return fs.readFileSync(path.join(root, '.node-version'), 'utf8').trim();
}

function git(root: string, args: readonly string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function stamp(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

const SCENARIOS: readonly { scenario: string; run: (root: string) => Promise<ScenarioRun> }[] = [
  { scenario: '2-plan', run: runPlanScenario },
  { scenario: '2-parallel', run: runParallelScenario },
  { scenario: '2-handoff', run: runHandoffScenario },
  { scenario: '2-fail', run: runFailScenario },
  { scenario: '2-claim', run: runClaimScenario },
  { scenario: '2-approvals', run: runApprovalsScenario },
  { scenario: '2-ceiling', run: runCeilingScenario },
  { scenario: '2-modes', run: runModesScenario },
  { scenario: '2-grants', run: runGrantsScenario },
  { scenario: '2-ask', run: runAskScenario },
  { scenario: '2-provider', run: runProviderScenario },
  { scenario: '2-reassign', run: runReassignScenario },
  { scenario: '2-instruct', run: runInstructScenario },
  { scenario: '2-pause', run: runPauseScenario },
  { scenario: '2-stop', run: runStopScenario },
  { scenario: '2-stop-task', run: () => runStopOneTask() },
  { scenario: '2-return', run: runReturnScenario },
];

async function timeOne(root: string, scenario: string, run: (root: string) => Promise<ScenarioRun>): Promise<PerfRun> {
  const started = Date.now();
  const result = await run(root);
  const wallMs = Date.now() - started;
  return { scenario, ...countCalls(result.events), wallMs };
}

export async function collectPerf(root: string, machineQuiet: boolean): Promise<{ report: PerfReport; file: string }> {
  const runs: PerfRun[] = [];
  for (const one of SCENARIOS) runs.push(await timeOne(root, one.scenario, one.run));
  const report: PerfReport = {
    node: process.version,
    commit: git(root, ['rev-parse', 'HEAD']),
    dirty: git(root, ['status', '--porcelain']) !== '',
    machineQuiet,
    runs,
  };
  const dir = path.join(root, 'out', 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `perf-stage2-${stamp(new Date())}.json`);
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  return { report, file };
}

function main(): Promise<void> {
  const mismatch = nodeMismatch(process.version, pinnedNode(ROOT));
  if (mismatch !== undefined) {
    process.stderr.write(`${mismatch}\n`);
    process.exitCode = 2;
    return Promise.resolve();
  }
  const machineQuiet = process.argv.includes('--quiet');
  return collectPerf(ROOT, machineQuiet).then(({ report, file }) => {
    const total = report.runs.reduce((sum, run) => sum + run.wallMs, 0);
    process.stdout.write(`${path.relative(ROOT, file)}  ${report.runs.length} 个场景  wallMs 合计 ${total}  machineQuiet=${String(report.machineQuiet)}\n`);
  });
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    await main();
  } catch (error: unknown) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
