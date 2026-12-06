// ST-0.5 探针（10 第 11 节 ST-0.5、SR-45、V-10-4；阶段 0 的 X0-05 移植而来，不引用实验目录）。
// 判据（照 10 第 11 节 ST-0.5 现文）：最小外壳窗口用登录码换到会话后退出；在主目录（数据目录除外）全文检索登录码和会话令牌，0 处。
// 再加两条（SR-43 日志里不留凭据，是同一个“值不落盘”的不变量）：
//   数据目录的 logs/ 里也必须 0 处；数据目录的其余文件里出现只作信息记录（数据目录本来就是允许落盘的地方，10 对它另有要求）。
// 报告只有路径（主目录写成 $HOME）、标签、计数；不含被检索的值，也不含任何文件内容。
// 自检：先在 canaryDir 里放两个随机内容的探针文件（一个新、一个把修改时间改到一天前），检索器必须找到新的、跳过旧的，
// 否则探针本身不可信，整体判不通过——“没找到”才有意义。
import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { buildNeedles, scanTree, type Hit, type NeedleSpec, type RootStats } from './scan.js';
import { shortPath } from './roots.js';

export interface Probe05Input {
  /** 产品的数据目录。 */
  dataDir: string;
  /** 主目录里要查的位置：名字 → 目录。 */
  roots: Readonly<Record<string, string>>;
  /** 不进入的位置（数据目录会自动加上）。 */
  excludes?: readonly string[];
  /** 要找的值：登录码、会话令牌。 */
  needles: readonly NeedleSpec[];
  /** 毫秒时间戳：主目录里只读此后改过的文件（自检的“旧文件”也以它为界）。 */
  since?: number;
  /** 自检用：必须是可写的目录，探针文件放进去、用完删掉。 */
  canaryDir: string;
  /** 报告里把这个前缀写成 $HOME。 */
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
