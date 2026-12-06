// Determination self-measurement golden:update Shared (11 Section 5.6): A scene runs twice, a new process every time, a new directory with different names
// (The catalogue is dependent on the existence of its own work tree); compare Yes hash The last one.hash All of them are more than regular sequences, and more than gold files.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { json, parseJson } from '@product/protocol';
import { classifyGolden, firstDiff, formatDiff, type GoldenVerdict } from './compare.js';
import type { ScenarioDef } from './index.js';
import type { RunOutput } from './run-one.js';

const RUN_TIMEOUT_MS = 180_000;
/** Two-time catalogues: different names, and the length of the path to the record (summarized, estimated) will also be revealed.*/
const RUN_DIRS = ['a', 'second-run-longer-name'] as const;

export interface GoldenPaths { root: string; runOne: string; goldenDir: string; work: string }

export function goldenPaths(root: string): GoldenPaths {
  return {
    root, runOne: path.join(root, 'tools', 'dist', 'scenarios', 'run-one.js'),
    goldenDir: path.join(root, 'fixtures', 'golden'), work: path.join(root, 'out', 'tmp', 'determinism'),
  };
}

export const goldenFile = (p: GoldenPaths, name: string): string => path.join(p.goldenDir, `${name}.events.jsonl`);

function isRunOutput(v: unknown): v is RunOutput {
  if (typeof v !== 'object' || v === null) return false;
  const strings = (x: unknown): boolean => Array.isArray(x) && x.every((s) => typeof s === 'string');
  return typeof Reflect.get(v, 'lastHash') === 'string' && typeof Reflect.get(v, 'verify') === 'string'
    && strings(Reflect.get(v, 'normalized')) && strings(Reflect.get(v, 'violations'));
}

function runOnce(p: GoldenPaths, name: string, round: number): RunOutput | string {
  const out = path.join(p.work, `${name}.${String(round)}.json`);
  fs.rmSync(out, { force: true });
  const base = path.join(p.work, `${name}-${RUN_DIRS[round - 1] ?? String(round)}`);
  const child = spawnSync(process.execPath, [p.runOne, name, base, out], { cwd: p.root, encoding: 'utf8', timeout: RUN_TIMEOUT_MS, killSignal: 'SIGKILL' });
  if (child.error !== undefined) return `第 ${String(round)} 遍没跑完：${child.error.message}`;
  if (child.status !== 0) return `第 ${String(round)} 遍退出码 ${String(child.status)}：${child.stderr.trim().split('\n').slice(-6).join('\n')}`;
  const parsed = parseJson(fs.readFileSync(out, 'utf8'), json());
  if (!parsed.ok || !isRunOutput(parsed.value)) return `第 ${String(round)} 遍的输出 ${path.relative(p.root, out)} 格式不对`;
  return parsed.value;
}

/** Return the regularized sequences twice; inconsistent, uncompleted, unrecorded verify Turn back the problem.*/
export function runTwice(p: GoldenPaths, def: ScenarioDef): { normalized: string[] } | { problems: string[] } {
  fs.mkdirSync(p.work, { recursive: true });
  const first = runOnce(p, def.name, 1);
  if (typeof first === 'string') return { problems: [first] };
  const second = runOnce(p, def.name, 2);
  if (typeof second === 'string') return { problems: [second] };
  const problems = [first, second].flatMap((r, i) => [
    ...(r.verify === 'pass' ? [] : [`第 ${String(i + 1)} 遍 replay-check verify ${r.verify}：${r.violations.join('；')}`]),
    ...(r.violations.length > 0 && r.verify === 'pass' ? [`第 ${String(i + 1)} 遍脚本没对上：${r.violations.join('；')}`] : []),
  ]);
  if (def.compare === 'hash' && first.lastHash !== second.lastHash) problems.push(`两遍最后一条的 hash 不同：${first.lastHash} / ${second.lastHash}`);
  const between = firstDiff(first.normalized, second.normalized);
  if (between !== undefined) problems.push(formatDiff('两遍的规范化序列', between));
  return problems.length > 0 ? { problems } : { normalized: first.normalized };
}

export type GoldenState = GoldenVerdict | 'missing';

/** Compared to the gold file: which is the first difference (if any).*/
export function againstGolden(p: GoldenPaths, name: string, now: readonly string[]): { state: GoldenState; diff: string[] } {
  const file = goldenFile(p, name);
  if (!fs.existsSync(file)) return { state: 'missing', diff: [] };
  const old = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l !== '');
  const diff = firstDiff(old, now);
  return { state: classifyGolden(old, now), diff: diff === undefined ? [] : [formatDiff('黄金文件（左）与这次（右）', diff)] };
}

/** What happens when the list of requests and the summary of the transmission records change, the line of change is remade; the other changes are for the precursor architect.*/
export function goldenAdvice(name: string, state: Exclude<GoldenState, 'same'>): string {
  const cmd = `npm run golden:update -- ${name} --reason "<改了什么>"`;
  if (state === 'missing') return `没有黄金文件 fixtures/golden/${name}.events.jsonl；两遍一致时运行 ${cmd} 新建`;
  if (state === 'request_digests_only') {
    return `只有请求清单和发送记录的摘要变了（事件的类型、顺序和其余字段都没变）。改了提示词、工具说明或上下文组成的那条线可以自己重做：`
      + `${cmd}；提交说明写“测试改动：重做黄金文件 ${name}；原因：<改了什么>；依据：Z-434”`;
  }
  return `事件序列或别的字段变了：先报架构师，不能自己重做（Z-434 第 4 条）；架构师同意后运行 ${cmd} --approved "<日期，裁决编号>"`;
}
