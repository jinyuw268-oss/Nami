// check:allowed（11 第 3.2 节；规则 E-09、CR-25）：依赖只许用 tools/check/allowed-deps.json 里的，版本精确一致。
// 查全仓库每个 package.json 的四类依赖（含开发依赖）和根的 package-lock.json：
// E-09 不在白名单；有条件才用的（better-sqlite3、ws、@electron/fuses）没有用户确认的标记。
// CR-25 版本不是精确值（^、~、范围、latest、git 或链接地址）、与白名单不一致、工作区包的依赖没写成它自己的版本；
//   锁文件里外部依赖项缺 integrity（打在别的包里的 inBundle 除外）、带安装脚本的不在白名单、许可证没有或不在白名单。
// 报告的 summary 附许可证类别汇总。白名单自己不全或写坏时只报它自己，不把每个依赖都当表外报一遍。
import { LEDGER_ID } from './lib/allow.js';
import { isRecord, parseJsonObject, type JsonDoc, type JsonRecord } from './lib/json.js';
import { readCargoDependencies, readSwiftDependencies } from './lib/foreign-manifests.js';
import { checkLicense } from './lib/licenses.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { listWorkspaces } from './lib/workspace.js';

export const ALLOWED_DEPS = 'tools/check/allowed-deps.json';
const LOCK = 'package-lock.json';
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
// 有条件才用的依赖（00 第 8.2 节、11 第 13 节）：在表里也要带确认的标记：approvedBy 是 user（用户逐条点名）或 architect（架构师按用户的原则同意，ref 写台账编号），加 approvedAt。
const CONDITIONAL: ReadonlySet<string> = new Set(['better-sqlite3', 'ws', '@electron/fuses']);
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const TOP = { line: 1, col: 1 };

interface AllowList { licenses: Set<string>; installScripts: Set<string>; npm: Map<string, string>; swift: Map<string, string>; cargo: Map<string, string> }

function finding(rule: 'E-09' | 'CR-25', file: string, at: { line: number; col: number }, message: string, hint: string, related?: string[]): RawFinding {
  return related === undefined ? { rule, file, ...at, message, hint } : { rule, file, ...at, message, hint, related };
}

function loadAllowList(ctx: CheckContext, found: RawFinding[]): AllowList | undefined {
  const complain = (at: { line: number; col: number }, message: string, hint: string): void => {
    found.push(finding('CR-25', ALLOWED_DEPS, at, message, hint));
  };
  if (!ctx.allFiles().includes(ALLOWED_DEPS)) {
    complain(TOP, `没有 ${ALLOWED_DEPS}`, '白名单要和代码一起入库（11 第 3.2 节）');
    return undefined;
  }
  const parsed = parseJsonObject(ALLOWED_DEPS, ctx.readText(ALLOWED_DEPS));
  if (!parsed.ok) {
    complain(parsed, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON');
    return undefined;
  }
  const doc: JsonDoc = parsed.doc;
  let usable = true;
  const section = (key: string, required: boolean): JsonRecord => {
    const value = doc.value[key];
    if (isRecord(value)) return value;
    if (required || value !== undefined) {
      complain(doc.positionOf([key]), `${key} 这一节缺了，或者不是对象`, `写成 { "${key}": { … } }`);
      usable = false;
    }
    return {};
  };
  const licenses = section('licenses', true);
  const installScripts = section('installScripts', true);
  const npm = section('npm', true);
  const swift = section('swift', false);
  const cargo = section('cargo', false);
  if (usable && Object.keys(licenses).length === 0) {
    complain(doc.positionOf(['licenses']), 'licenses 是空的，没有一种许可证放得过', '初值见 11 第 3.2 节：MIT、ISC、BSD-2-Clause、BSD-3-Clause、Apache-2.0、0BSD、BlueOak-1.0.0');
    usable = false;
  }
  if (!usable) return undefined;
  const entriesOf = (kind: 'npm' | 'swift' | 'cargo', record: JsonRecord): Map<string, string> => {
    const entries = new Map<string, string>();
    for (const [name, entry] of Object.entries(record)) {
      const at = doc.positionOf([kind, name]);
      const version = isRecord(entry) ? entry['version'] : undefined;
      const ref = isRecord(entry) ? entry['ref'] : undefined;
      if (typeof version !== 'string' || !EXACT.test(version) || typeof ref !== 'string' || ref === '') {
        complain(at, `${kind} 里的 ${name} 缺 version（精确版本）或 ref（章节或台账号）`, '写成 { "version": "x.y.z", "ref": "11 第 13 节" }');
        continue;
      }
      const by = isRecord(entry) ? entry['approvedBy'] : undefined;
      const approvedAt = isRecord(entry) ? entry['approvedAt'] : undefined;
      if (by !== undefined) {
        if (by !== 'user' && by !== 'architect') {
          complain(at, `${name} 的 approvedBy 只能是 "user" 或 "architect"，这里写的是 ${JSON.stringify(by)}`, 'user：用户逐条点过名；architect：架构师按用户定下的原则同意的（11 第 3.2 节）');
          continue;
        }
        if (typeof approvedAt !== 'string' || approvedAt === '') {
          complain(at, `${name} 写了 approvedBy 却没有 approvedAt（确认的日期）`, '写上确认的日期，如 "2026-11-11"');
          continue;
        }
        if (by === 'architect' && !LEDGER_ID.test(ref)) {
          complain(at, `${name} 由架构师同意，ref 里要写依据的台账编号（如 C-96），这里没有`, 'ref 写成“台账 C-96（用户的原话）；架构师已告知用户”这样，让人能查到依据（11 第 3.2 节）');
          continue;
        }
      }
      if (kind === 'npm' && CONDITIONAL.has(name) && by === undefined) {
        complain(at, `${name} 是有条件才用的依赖，要带 approvedBy（"user" 或 "architect"）和 approvedAt（确认的日期）`, '确认之后才登记；architect 的 ref 要写台账编号（11 第 3.2 节）');
        continue;
      }
      entries.set(name, version);
    }
    return entries;
  };
  const npmEntries = entriesOf('npm', npm);
  const swiftEntries = entriesOf('swift', swift);
  const cargoEntries = entriesOf('cargo', cargo);
  return { licenses: new Set(Object.keys(licenses)), installScripts: new Set(Object.keys(installScripts)), npm: npmEntries, swift: swiftEntries, cargo: cargoEntries };
}

function checkManifests(ctx: CheckContext, list: AllowList, found: RawFinding[]): void {
  const workspaceVersions = new Map(listWorkspaces(ctx.root).map((pkg) => [pkg.name, String(pkg.manifest['version'] ?? '')]));
  for (const file of ctx.allFiles().filter((candidate) => candidate === 'package.json' || candidate.endsWith('/package.json'))) {
    const parsed = parseJsonObject(file, ctx.readText(file));
    if (!parsed.ok) {
      found.push(finding('CR-25', file, parsed, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON'));
      continue;
    }
    const doc = parsed.doc;
    for (const field of FIELDS) {
      const deps = doc.value[field];
      if (!isRecord(deps)) continue;
      for (const [name, value] of Object.entries(deps)) {
        const spec = typeof value === 'string' ? value : '';
        const at = doc.positionOf([field, name]);
        const add = (rule: 'E-09' | 'CR-25', message: string, hint: string): void => {
          found.push(finding(rule, file, at, message, hint, [ALLOWED_DEPS]));
        };
        const own = workspaceVersions.get(name);
        if (own !== undefined) {
          if (spec !== own) add('CR-25', `工作区包 ${name} 的依赖要写它自己的版本，这里写的是 "${spec}"`, `写成 "${name}": "${own}"（不写 *、^、~）`);
          continue;
        }
        const allowed = list.npm.get(name);
        if (allowed === undefined) {
          const conditional = CONDITIONAL.has(name);
          add('E-09', conditional ? `${name} 是有条件才用的依赖，白名单里没有用户确认的登记` : `${name} 不在白名单 allowed-deps.json 里`,
            conditional ? '先确认（用户，或架构师按用户的原则），再在 allowed-deps.json 登记并带 approvedBy、approvedAt（11 第 3.2 节）' : '新增依赖要架构师同意（11 第 2.3 节第 2 项，裁决 Z-216）；同意后在 allowed-deps.json 登记版本和依据');
        } else if (!EXACT.test(spec)) {
          add('CR-25', `${name} 的版本 "${spec}" 不是精确值`, '写精确版本，不许 ^、~、范围、latest、git 或链接地址（11 第 3.2 节）');
        } else if (spec !== allowed) {
          add('CR-25', `${name} 写的是 ${spec}，白名单里是 ${allowed}`, '版本以白名单为准；要升级先报架构师同意再改白名单（11 第 2.3 节第 2 项，裁决 Z-216）');
        }
      }
    }
  }
}

function checkForeign(ctx: CheckContext, list: AllowList, found: RawFinding[]): void {
  for (const file of ctx.allFiles()) {
    const base = file.slice(file.lastIndexOf('/') + 1);
    const swift = base === 'Package.swift';
    if (!swift && base !== 'Cargo.toml') continue;
    const kind = swift ? 'Swift' : 'Cargo';
    const table = swift ? list.swift : list.cargo;
    for (const dep of swift ? readSwiftDependencies(ctx.readText(file)) : readCargoDependencies(ctx.readText(file))) {
      const allowed = table.get(dep.name);
      const add = (rule: 'E-09' | 'CR-25', message: string, hint: string): void => {
        found.push(finding(rule, file, { line: dep.line, col: dep.col }, message, hint, [ALLOWED_DEPS]));
      };
      if (allowed === undefined) add('E-09', `${kind} 依赖 ${dep.name} 不在白名单 allowed-deps.json 里`, `新增依赖要架构师同意（11 第 2.3 节第 2 项，裁决 Z-216）；同意后登记在 allowed-deps.json 的 ${swift ? 'swift' : 'cargo'} 一节`);
      else if (!dep.exact) add('CR-25', `${kind} 依赖 ${dep.name} 的写法 ${dep.spec} 不是精确版本`, swift ? '写成 exact: "x.y.z"' : '写成 "=x.y.z"');
      else if (dep.version !== allowed) add('CR-25', `${dep.name} 写的是 ${dep.version}，白名单里是 ${allowed}`, '版本以白名单为准；要升级先报架构师同意再改白名单（11 第 2.3 节第 2 项，裁决 Z-216）');
    }
  }
}

function checkLock(ctx: CheckContext, list: AllowList, found: RawFinding[]): void {
  if (!ctx.allFiles().includes('package.json')) return;
  if (!ctx.allFiles().includes(LOCK)) {
    found.push(finding('CR-25', LOCK, TOP, `没有 ${LOCK}`, '锁文件要入库，用 npm ci 按它装（11 第 10.2 节）'));
    return;
  }
  const parsed = parseJsonObject(LOCK, ctx.readText(LOCK));
  if (!parsed.ok) {
    found.push(finding('CR-25', LOCK, parsed, `不是合法的 JSON：${parsed.message}`, '重新生成锁文件'));
    return;
  }
  const doc = parsed.doc;
  const packages = doc.value['packages'];
  const counts: Record<string, number> = {};
  let total = 0;
  for (const [key, entry] of Object.entries(isRecord(packages) ? packages : {})) {
    const marker = 'node_modules/';
    const at = key.lastIndexOf(marker);
    if (at < 0 || !isRecord(entry) || entry['link'] === true) continue;
    const name = key.slice(at + marker.length);
    total += 1;
    const add = (path: readonly string[], message: string, hint: string, related?: string[]): void => {
      found.push(finding('CR-25', LOCK, doc.positionOf(['packages', key, ...path]), message, hint, related));
    };
    if (typeof entry['integrity'] !== 'string' && entry['inBundle'] !== true) add([], `${name} 没有 integrity`, '重新运行 npm install --package-lock-only 生成；不许用没有摘要的来源（11 第 3.2 节）');
    if (entry['hasInstallScript'] === true && !list.installScripts.has(name)) {
      add(['hasInstallScript'], `${name} 带安装脚本，不在白名单的 installScripts 里`, '依赖默认不运行安装脚本；要放行先报架构师同意（11 第 2.3 节第 2 项，裁决 Z-216）', [ALLOWED_DEPS]);
    }
    const license = entry['license'];
    if (typeof license !== 'string') {
      add([], `${name} 的锁文件项没有 license 字段`, '查清它的许可证；写不出来就不能用', [ALLOWED_DEPS]);
      continue;
    }
    counts[license] = (counts[license] ?? 0) + 1;
    const verdict = checkLicense(license, list.licenses);
    if (!verdict.ok) add(['license'], `${name} 的许可证 ${license} 不在白名单里：${verdict.outside.join('、')}`, '许可证类别要用户同意才能加（11 第 3.2 节 BlueOak 一段是例子）', [ALLOWED_DEPS]);
  }
  ctx.summary['licenses'] = counts;
  ctx.summary['packages'] = total;
}

export const check: CheckDefinition = {
  name: 'allowed',
  rules: ['CR-25', 'E-09'],
  run(ctx) {
    const found: RawFinding[] = [];
    const list = loadAllowList(ctx, found);
    if (list === undefined) return found;
    checkManifests(ctx, list, found);
    checkForeign(ctx, list, found);
    checkLock(ctx, list, found);
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
