// ST-0.5 Probe (10 § 11)ST-0.5, SR-45, V-10-4;stage 0 X0-05 I'm here for transplants, not citing the lab catalogue.
// Decision (supra. 10, section 11)ST-0.5 In the current text: The smallest shell window is replaced by a login code for the session and exits; the full-text search login and session tokens are in the main directory (except for the data directory), 0 places.
// Add two more.SR-43 The log is not supported by a document, it is a non-variant of the same "no-deposit":
//   Data Directory logs/It must also be zero; only information records appear in the rest of the data catalogue (data catalogue is where the disk is allowed, 10 is otherwise required).
// Only path to report (main directory written in $)HOME), tag, count; does not contain the value to be retrieved, nor does it contain any file contents.
// Self-examination: first canaryDir Two random probe files (a new one that changed the change to a day ago) must be found in the searcher, and the old one must be replaced.
// Otherwise, the probe itself is not credible and the whole thing is not passed -- "no found" means nothing.
import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { buildNeedles, scanTree, type Hit, type NeedleSpec, type RootStats } from './scan.js';
import { shortPath } from './roots.js';

export interface Probe05Input {
  /** The product's data catalogue.*/
  dataDir: string;
  /** Location to be found in home directory: name, directory.*/
  roots: Readonly<Record<string, string>>;
  /** Do not enter (data directories automatically add).*/
  excludes?: readonly string[];
  /** Value to be found: login code, message token.*/
  needles: readonly NeedleSpec[];
  /** milliseconds of time stamp: only the files that have been modified since then are in the home directory (the self-checked "old file" also uses it as a frame of reference).*/
  since?: number;
  /** Self-check: It must be a written directory, the probe file is put in, deleted.*/
  canaryDir: string;
  /** This prefix is written in the report HOME. */
  home: string;
}

export interface SelfCheck { ok: boolean; foundNew: boolean; skippedOld: boolean | null }
export interface Probe05Result {
  pass: boolean;
  failures: string[];
  outside: { hits: Hit[]; roots: Record<string, RootStats> };
  dataDirLogs: { exists: boolean; hits: Hit[] };
  dataDirOther: { hits: Hit[] };
  selfCheck: SelfCheck;
}

const DAY_MS = 86_400_000;

async function exists(target: string): Promise<boolean> {
  try {
    await fsp.lstat(target);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code !== 'ENOENT' && error.code !== 'ENOTDIR';
  }
}

export async function selfCheck(canaryDir: string, since: number | undefined): Promise<SelfCheck> {
  const value = `FAKE-canary-${randomBytes(18).toString('hex')}`;
  const stamp = randomBytes(4).toString('hex');
  const fresh = path.join(canaryDir, `st05-canary-new-${stamp}`);
  const stale = path.join(canaryDir, `st05-canary-old-${stamp}`);
  const needles = buildNeedles([{ label: 'canary', value }]);
  try {
    await fsp.writeFile(fresh, `x ${value} x`);
    await fsp.writeFile(stale, `x ${value} x`);
    const old = (Date.now() - DAY_MS) / 1000;
    await fsp.utimes(stale, old, old);
    const result = await scanTree({ roots: [canaryDir], needles, ...(since === undefined ? {} : { since }) });
    const paths = result.hits.filter((hit) => hit.path === fresh || hit.path === stale).map((hit) => hit.path);
    const foundNew = paths.includes(fresh);
    const skippedOld = since === undefined ? null : !paths.includes(stale);
    return { ok: foundNew && skippedOld !== false, foundNew, skippedOld };
  } finally {
    await fsp.rm(fresh, { force: true });
    await fsp.rm(stale, { force: true });
  }
}

export async function runSt05(input: Probe05Input): Promise<Probe05Result> {
  const failures: string[] = [];
  const needles = buildNeedles(input.needles);
  const dataDir = path.resolve(input.dataDir);
  const rel = (hits: Hit[]): Hit[] => hits.map((hit) => ({ ...hit, path: shortPath(hit.path, input.home) }));

  const checked = await selfCheck(input.canaryDir, input.since);
  if (!checked.ok) failures.push(`探针自检失败（找到新探针文件：${checked.foundNew}；跳过旧探针文件：${String(checked.skippedOld)}），检索结果不可信`);

  const names = Object.keys(input.roots);
  const outsideScan = await scanTree({ roots: names.map((name) => input.roots[name] ?? ''), needles, exclude: [...(input.excludes ?? []), dataDir], ...(input.since === undefined ? {} : { since: input.since }) });
  const rootStats: Record<string, RootStats> = {};
  for (const name of names) rootStats[name] = outsideScan.roots[input.roots[name] ?? ''] ?? { exists: false, dirsSeen: 0, dirsDenied: 0, filesSeen: 0, filesRead: 0, bytesRead: 0, symlinksSkipped: 0, specialSkipped: 0, skippedLarge: 0, errors: {} };
  if (!Object.values(rootStats).some((stats) => stats.exists && stats.filesRead > 0)) failures.push('主目录里没有读到任何文件（位置都不存在，或 since 之后没有改过的文件），“0 处”没有意义');
  if (outsideScan.hits.length > 0) failures.push(`数据目录之外有 ${outsideScan.hits.length} 个文件含登录码或会话令牌（ST-0.5、SR-45）`);

  const dataDirExists = await exists(dataDir);
  if (!dataDirExists) failures.push('数据目录不存在：外壳没有跑起来，或数据目录给错了');
  const logsDir = path.join(dataDir, 'logs');
  const logsExist = dataDirExists && (await exists(logsDir));
  const logsScan = logsExist ? await scanTree({ roots: [logsDir], needles }) : { roots: {}, hits: [] };
  if (logsScan.hits.length > 0) failures.push(`数据目录的 logs/ 里有 ${logsScan.hits.length} 个文件含登录码或会话令牌（SR-43）`);
  const otherScan = dataDirExists ? await scanTree({ roots: [dataDir], needles, exclude: [logsDir] }) : { roots: {}, hits: [] };

  return {
    pass: failures.length === 0,
    failures,
    outside: { hits: rel(outsideScan.hits), roots: rootStats },
    dataDirLogs: { exists: logsExist, hits: rel(logsScan.hits) },
    dataDirOther: { hits: rel(otherScan.hits) },
    selfCheck: checked,
  };
}
