// check:direction (11) Section 3.2; Rules CR-04, E-01, E-08, E-16: Parsing packages/Imports of each of the next files, maps to the package, contrasts 00 Section 7.2.
// E-01 Arrow direction (includes that the inner plugins are not quoted from each other, and that no package is quoted)service and ui No product packs.tools/); E-08 Just...shell Reference electron With @product/shell;
// E-16 The box is unconnected.package.json The declaration depends on the actual import (import must declare, declaration must be imported,@types/:: Except for the provision of the above-mentioned information;
// CR-04 No deep import, no relative path overload, src/No quote testkit Four bags.src/No quote node: With the library on the other side of the browser... no immunity.
// tools/- It's not a product package.tools/: the product package it refers to is by its name, not imported deep, without the relative path of drilling packages/,
// And...tools/package.json The statement (version 0.0) stated that it was not available for the time being, because the scripts of the lines were separated.tools/experiments/No, no, no.
import path from 'node:path';
import { classifySpecifier, collectImports, type ImportRef } from './lib/imports.js';
import { isRecord, readJsonFile, type JsonRecord } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { listWorkspaces } from './lib/workspace.js';

const SOURCE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const SHARED_ROLES: ReadonlySet<string> = new Set(['protocol', 'contracts', 'projection', 'client']);
const BROWSER_ONLY: ReadonlySet<string> = new Set(['react', 'react-dom', 'pixi.js']);

// Section 7.2 diagram: Each package can be imported directly (a pass-out of arrows). Key is 00 Section 7.1 ' s directory name, plugin Representative packages/plugins/11 built-in plugins.
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  protocol: [],
  contracts: ['protocol'],
  projection: ['protocol'],
  client: ['protocol'],
  kernel: ['contracts', 'protocol'],
  'plugin-sdk': ['contracts', 'protocol'],
  plugin: ['contracts', 'projection', 'protocol'],
  service: ['kernel', 'plugin', 'contracts', 'projection', 'protocol'],
  ui: ['projection', 'client', 'protocol'],
  testkit: ['contracts', 'projection', 'client', 'protocol'],
  shell: ['protocol'],
};

interface Pkg { dir: string; name: string; role: string | undefined; manifest: JsonRecord }
interface Site { file: string; line: number; col: number }
interface Problem { rule: string; message: string; hint: string }

function roleOf(dir: string): string | undefined {
  if (dir === 'tools') return 'tools';
  if (dir.startsWith('packages/plugins/')) return 'plugin';
  const name = dir.startsWith('packages/') ? dir.slice('packages/'.length) : '';
  return Object.hasOwn(ALLOWED, name) ? name : undefined;
}

function roleName(role: string): string {
  return role === 'plugin' ? '内置插件' : role;
}

function permitted(role: string, allowed: readonly string[]): string {
  return allowed.length === 0 ? `${roleName(role)} 不依赖任何包` : `${roleName(role)} 只能依赖 ${allowed.map(roleName).join('、')}`;
}

// From from Package Import to What's wrong with the bag (all workspace packages, not the same); no problem of returning undefined.
function directionProblem(from: Pkg, to: Pkg, inSrc: boolean): Problem | undefined {
  const fromRole = from.role;
  if (fromRole === undefined || fromRole === 'tools') return undefined;
  const [a, b] = [from.name, to.name];
  if (to.role === 'tools') return { rule: 'E-01', message: `产品包 ${a} 引用了 ${b}`, hint: 'tools/ 不进安装包，只能它引用产品包，不能反过来（00 第 7.2 节第 6 条）' };
  if (to.role === 'shell') return { rule: 'E-08', message: `${a} 引用了外壳 ${b}`, hint: '本机服务和别的包不引用外壳，外壳启动本机服务靠进程和管道（00 第 3.3 节）' };
  if (to.role === 'service' || to.role === 'ui') return { rule: 'E-01', message: `${a} 依赖了 ${b}`, hint: '任何包都不得依赖 service、ui、shell（00 第 7.2 节第 2 条）' };
  if (fromRole === 'plugin' && to.role === 'plugin') return { rule: 'E-01', message: `内置插件 ${a} 引用了内置插件 ${b}`, hint: '插件互不引用，只经 contracts 里的接口协作，由内核装配（00 第 7.2 节第 1 条）' };
  if (to.role === 'testkit') {
    if (inSrc) return { rule: 'CR-04', message: `${a} 的 src/ 引用了 ${b}`, hint: '产品代码不得引用 testkit，只有 test/ 可以（11 第 2.2 节 CR-04）' };
    return ALLOWED['testkit']?.includes(fromRole) === true
      ? { rule: 'E-01', message: `${a} 的测试引用了 ${b}`, hint: `testkit 依赖 ${a}，它的测试再引用 testkit 会成环；这个包的测试只用 node:test 与 node:assert` }
      : undefined;
  }
  const allowed = ALLOWED[fromRole] ?? [];
  return to.role !== undefined && allowed.includes(to.role)
    ? undefined
    : { rule: 'E-01', message: `${a} 不能导入 ${b}`, hint: `${permitted(fromRole, allowed)}（00 第 7.2 节的图）；要协作就经 contracts 里的接口` };
}

// Tarjan: Each mutually accessible group (more than one member).
function cycles(edges: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const groups: string[][] = [];
  const visit = (node: string): void => {
    index.set(node, index.size);
    low.set(node, index.get(node) ?? 0);
    stack.push(node);
    onStack.add(node);
    for (const next of [...(edges.get(node) ?? [])].sort()) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node) ?? 0, low.get(next) ?? 0));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node) ?? 0, index.get(next) ?? 0));
      }
    }
    if (low.get(node) !== index.get(node)) return;
    const group: string[] = [];
    for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
      onStack.delete(member);
      group.push(member);
      if (member === node) break;
    }
    if (group.length > 1) groups.push(group.sort());
  };
  for (const node of [...edges.keys()].sort()) if (!index.has(node)) visit(node);
  return groups;
}

function declaredNames(manifest: JsonRecord): Map<string, string> {
  const names = new Map<string, string>();
  for (const field of DEPENDENCY_FIELDS) {
    const entries = manifest[field];
    if (isRecord(entries)) for (const name of Object.keys(entries)) if (!names.has(name)) names.set(name, field);
  }
  return names;
}

function analyze(ctx: CheckContext): RawFinding[] {
  const found: RawFinding[] = [];
  const all = listWorkspaces(ctx.root).map((pkg): Pkg => ({ dir: pkg.dir, name: pkg.name, role: roleOf(pkg.dir), manifest: pkg.manifest }));
  const products = all.filter((pkg) => pkg.dir.startsWith('packages/'));
  const byName = new Map(all.map((pkg) => [pkg.name, pkg]));
  const names = new Set(byName.keys());
  const owners = [...products].sort((a, b) => b.dir.length - a.dir.length);
  const toolsPkg = all.find((pkg) => pkg.dir === 'tools');
  const imported = new Map<string, Map<string, Site>>();
  const edges = new Map<string, Map<string, Site>>();

  for (const pkg of products.filter((candidate) => candidate.role === undefined)) {
    found.push({ rule: 'E-01', file: `${pkg.dir}/package.json`, line: 1, col: 1, message: `${pkg.dir} 不在 00 第 7.1 节的 21 个包里，检查没有它的允许表`, hint: '新增包要先按 00 第 9.5 节提出，不自己加' });
  }

  const inspect = (pkg: Pkg, file: string, ref: ImportRef): void => {
    const site: Site = { file, line: ref.line, col: ref.col };
    const add = (problem: Problem): void => {
      found.push({ ...problem, file, line: ref.line, col: ref.col });
    };
    const inSrc = file.startsWith(`${pkg.dir}/src/`);
    const shared = SHARED_ROLES.has(pkg.role ?? '') && inSrc;
    const record = (name: string): void => {
      const seen = imported.get(pkg.name) ?? new Map<string, Site>();
      if (!seen.has(name)) seen.set(name, site);
      imported.set(pkg.name, seen);
    };
    if (ref.kind === 'types') {
      if (shared && /^(?:node|@types\/node)(?:\/|$)/.test(ref.specifier)) add({ rule: 'CR-04', message: '共用包用三斜线指令引进了 Node 的类型', hint: '共用包的 types 是 []，要在 Node 和浏览器里都能跑（00 第 7.2 节第 4 条）' });
      return;
    }
    if (ref.kind === 'lib') {
      if (shared && ref.specifier.toLowerCase().startsWith('dom')) add({ rule: 'CR-04', message: '共用包用三斜线指令引进了 DOM 的类型', hint: '共用包的 lib 是 ES2023、WebWorker（11 第 2.1 节）' });
      return;
    }
    const target = classifySpecifier(ref.specifier, names);
    switch (target.kind) {
      case 'relative': {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), ref.specifier));
        if (resolved === pkg.dir || resolved.startsWith(`${pkg.dir}/`)) return;
        if (pkg.role === 'tools') {
          if (resolved === 'packages' || resolved.startsWith('packages/')) add({ rule: 'CR-04', message: `tools/ 用相对路径 ${ref.specifier} 钻进了 packages/`, hint: '引用产品包要写 import \'@product/<包>\'，并在 tools/package.json 里声明（11 第 2.2 节 CR-04）' });
          return;
        }
        const intoTools = resolved === 'tools' || resolved.startsWith('tools/');
        add({ rule: intoTools ? 'E-01' : 'CR-04', message: `相对路径 ${ref.specifier} 越出了 ${pkg.dir}`, hint: intoTools ? 'tools/ 不进安装包，产品包不得引用（00 第 7.2 节第 6 条）' : '跨包只能 import \'@product/<包>\'（11 第 2.2 节 CR-04）' });
        return;
      }
      case 'builtin':
        if (shared) add({ rule: 'CR-04', message: `共用包的 src/ 引用了 Node 内置模块 ${ref.specifier}`, hint: 'protocol、contracts、projection、client 要在 Node 和浏览器里都能跑，Node 的东西放进用它的包（00 第 7.2 节第 4 条）' });
        return;
      case 'unknown-workspace':
        add({ rule: 'CR-04', message: `没有这个包：${target.name}`, hint: '包名照 00 第 7.1 节；写错了就改，要新增包先按 00 第 9.5 节提出' });
        return;
      case 'external':
        record(target.name);
        if (target.name === 'electron' && pkg.role !== 'shell') add({ rule: 'E-08', message: `${pkg.name} 引用了 electron`, hint: '只有 shell 可以依赖 electron（00 第 7.2 节第 3 条）' });
        else if (shared && BROWSER_ONLY.has(target.name)) add({ rule: 'CR-04', message: `共用包的 src/ 引用了浏览器那一侧的库 ${target.name}`, hint: '这类库只给 ui 用（00 第 7.2 节第 4 条）' });
        return;
      case 'workspace': {
        const to = byName.get(target.name);
        if (to === undefined) return;
        if (to.name === pkg.name) {
          add({ rule: 'E-16', message: `${pkg.name} 用包名导入了自己`, hint: '包内用相对路径' });
          return;
        }
        record(to.name);
        if (pkg.role !== 'tools' && to.dir.startsWith('packages/')) {
          const out = edges.get(pkg.name) ?? new Map<string, Site>();
          if (!out.has(to.name)) out.set(to.name, site);
          edges.set(pkg.name, out);
        }
        if (target.deep) add({ rule: 'CR-04', message: `深层导入 ${ref.specifier}`, hint: `只从包的入口导入：import '${to.name}'（11 第 2.2 节 CR-04）` });
        const problem = directionProblem(pkg, to, inSrc);
        if (problem !== undefined) add(problem);
        return;
      }
    }
  };

  for (const file of ctx.allFiles()) {
    if (!SOURCE.test(file)) continue;
    const inTools = toolsPkg !== undefined && file.startsWith('tools/') && !file.startsWith('tools/experiments/');
    if (!file.startsWith('packages/') && !inTools) continue;
    const owner = inTools ? toolsPkg : owners.find((pkg) => file.startsWith(`${pkg.dir}/`));
    if (owner !== undefined) for (const ref of collectImports(file, ctx.readText(file))) inspect(owner, file, ref);
  }

  for (const pkg of toolsPkg === undefined ? products : [...products, toolsPkg]) {
    const manifest = `${pkg.dir}/package.json`;
    const declared = declaredNames(pkg.manifest);
    const seen = imported.get(pkg.name) ?? new Map<string, Site>();
    const isTools = pkg.role === 'tools';
    for (const [name, site] of seen) {
      if (declared.has(name) || (isTools && !byName.has(name))) continue;
      found.push({ rule: 'E-16', ...site, message: `导入了 ${name}，${manifest} 里没有声明`, hint: byName.has(name) ? `在 dependencies 或 devDependencies 里写 "${name}": "${String(byName.get(name)?.manifest['version'] ?? '0.0.0')}"` : '在 package.json 里声明，版本写精确值', related: [manifest] });
    }
    if (isTools) continue;
    const unused = [...declared].filter(([name]) => !seen.has(name) && !name.startsWith('@types/'));
    if (unused.length === 0) continue;
    const doc = readJsonFile(ctx.root, manifest);
    const sources = ctx.allFiles().filter((file) => file.startsWith(`${pkg.dir}/`) && SOURCE.test(file));
    for (const [name, field] of unused) {
      found.push({ rule: 'E-16', file: manifest, ...doc.positionOf([field, name]), message: `声明了 ${name}，包里却没有导入它`, hint: '删掉这条声明；第一次导入时才声明（分工计划 3.3 第 4 条）', related: sources });
    }
  }

  for (const group of cycles(new Map([...edges].map(([from, out]) => [from, new Set(out.keys())])))) {
    const sites = [...edges].filter(([from]) => group.includes(from)).flatMap(([, out]) => [...out].filter(([to]) => group.includes(to)).map(([, site]) => site));
    const first = sites.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line))[0];
    if (first !== undefined) found.push({ rule: 'E-16', ...first, message: `包之间成环：${group.join('、')}`, hint: '拆掉其中一条依赖，公共的接口放进 contracts（00 第 7.2 节第 5 条）' });
  }
  return found;
}

export const check: CheckDefinition = {
  name: 'direction',
  rules: ['CR-04', 'E-01', 'E-08', 'E-16'],
  run: analyze,
};

if (import.meta.main) process.exitCode = await main(check);
