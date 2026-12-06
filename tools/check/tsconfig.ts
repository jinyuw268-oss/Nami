// check:tsconfig (11) Section 3.2, CR-01: Each area pack is direct extends Root tsconfig.base.json;11 Section 2.1 options are in base The value of the in-line is correct.
// The bags are not covered.strict The community is not relaxed; module and moduleResolution Actual value (%2)ui Use esnext Add bundler The rest nodenext);
// Four bags.lib, types;packed references and package.json Reliance on workspace packages is consistent; root tsconfig.json Quote all work area packages. No immunity.
// Share of packages and ui (types Yes, it is.test/It's a stand-alone project.test/tsconfig.json: with node Type, Reference src Project, products still fall in < package > /dist/test/,
// Pack your own.tsconfig.json Not anymore.include test;with this project package, root tsconfig.json I'm not sure I'm going to be able to do that.npm test Scripts first.tsc -b test.
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, parseJsonObject, type JsonDoc, type JsonRecord } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { listWorkspaces, type WorkspacePackage } from './lib/workspace.js';

const RULE = 'CR-01';
const BASE = 'tsconfig.base.json';
const FIXED: Readonly<Record<string, boolean | string>> = {
  strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, noImplicitOverride: true, noImplicitReturns: true,
  noFallthroughCasesInSwitch: true, noUnusedLocals: true, noUnusedParameters: true, forceConsistentCasingInFileNames: true,
  erasableSyntaxOnly: true, verbatimModuleSyntax: true, composite: true, sourceMap: true, target: 'ES2023',
};
const STRICT_FAMILY = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes', 'strictBindCallApply', 'strictPropertyInitialization',
  'strictBuiltinIteratorReturn', 'noImplicitThis', 'useUnknownInCatchVariables', 'alwaysStrict'];
const SHARED = ['packages/protocol', 'packages/contracts', 'packages/projection', 'packages/client'];
const UI = 'packages/ui';
const TEST_PROJECT = 'test/tsconfig.json';
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function same(actual: unknown, want: boolean | string): boolean {
  return typeof want === 'string' ? typeof actual === 'string' && actual.toLowerCase() === want.toLowerCase() : actual === want;
}

function sameList(actual: unknown, want: readonly string[]): boolean {
  if (!Array.isArray(actual)) return false;
  const have = new Set(actual.map((item: unknown) => String(item).toLowerCase()));
  return have.size === want.length && want.every((item) => have.has(item.toLowerCase()));
}

function record(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

class Findings {
  readonly list: RawFinding[] = [];
  add(doc: JsonDoc, at: readonly (string | number)[], message: string, hint: string, related?: string[]): void {
    const where = { rule: RULE, file: doc.file, ...doc.positionOf(at), message, hint };
    this.list.push(related === undefined ? where : { ...where, related });
  }
}

function load(ctx: CheckContext, file: string, found: Findings, owner: string): JsonDoc | undefined {
  if (!fs.existsSync(path.join(ctx.root, file))) {
    found.list.push({ rule: RULE, file: owner, line: 1, col: 1, message: `没有 ${file}`, hint: '按 11 第 2.1 节建这个文件' });
    return undefined;
  }
  const parsed = parseJsonObject(file, ctx.readText(file));
  if (parsed.ok) return parsed.doc;
  found.list.push({ rule: RULE, file, line: parsed.line, col: parsed.col, message: `不是合法的 JSON：${parsed.message}`, hint: '改成合法的 JSON' });
  return undefined;
}

function checkBase(base: JsonDoc, found: Findings): void {
  const options = record(base.value['compilerOptions']);
  for (const [key, want] of Object.entries(FIXED)) {
    if (options[key] === undefined) found.add(base, ['compilerOptions'], `缺少 ${key}`, `按 11 第 2.1 节加上 "${key}": ${JSON.stringify(want)}`);
    else if (!same(options[key], want)) found.add(base, ['compilerOptions', key], `${key} 应为 ${JSON.stringify(want)}`, '改回 11 第 2.1 节的取值');
  }
  for (const key of STRICT_FAMILY) {
    if (options[key] === false) found.add(base, ['compilerOptions', key], `${key} 设成了 false，放宽了 strict`, '删掉这一项');
  }
}

// references; not the delivery of the workspace package undefined.
function referencedDirs(ctx: CheckContext, doc: JsonDoc, fromDir: string, dirs: ReadonlySet<string>): (string | undefined)[] {
  const refs = doc.value['references'];
  return (Array.isArray(refs) ? refs : []).map((ref: unknown) => {
    const target = record(ref)['path'];
    if (typeof target !== 'string') return undefined;
    const dir = path.relative(ctx.root, path.resolve(ctx.root, fromDir, target)).split(path.sep).join('/');
    return dirs.has(dir) ? dir : undefined;
  });
}

function resolved(ctx: CheckContext, fromDir: string, target: string): string {
  return path.relative(ctx.root, path.resolve(ctx.root, fromDir, target)).split(path.sep).join('/');
}

function namesTest(entry: unknown): boolean {
  if (typeof entry !== 'string') return false;
  const normal = entry.replace(/^(\.\/)+/, '');
  return normal === 'test' || normal.startsWith('test/');
}

function hasTestSources(ctx: CheckContext, pkg: WorkspacePackage): boolean {
  return ctx.allFiles().some((file) => file.startsWith(`${pkg.dir}/test/`) && /\.tsx?$/.test(file));
}

function expectedLib(pkg: WorkspacePackage, packageOptions: JsonRecord): readonly string[] | undefined {
  if (SHARED.includes(pkg.dir)) return ['ES2023', 'WebWorker'];
  if (pkg.dir === UI) return ['ES2023', 'DOM'];
  const lib = packageOptions['lib'];
  return Array.isArray(lib) ? lib.map(String) : undefined;
}

// - I'm not gonna do this.test/tsconfig.json: Test is independent, not allowed node Type Insight src Engineering
function checkTestProject(ctx: CheckContext, pkg: WorkspacePackage, packageOptions: JsonRecord, baseOptions: JsonRecord, byDir: ReadonlyMap<string, string>, found: Findings): void {
  const file = `${pkg.dir}/${TEST_PROJECT}`;
  const testDir = `${pkg.dir}/test`;
  const doc = load(ctx, file, found, `${pkg.dir}/package.json`);
  if (doc === undefined) return;
  const options = record(doc.value['compilerOptions']);
  const extended = doc.value['extends'];
  const parents = typeof extended === 'string' ? [extended] : Array.isArray(extended) ? extended.filter((e: unknown) => typeof e === 'string') : [];
  if (!parents.some((parent) => path.resolve(ctx.root, testDir, String(parent)) === path.resolve(ctx.root, BASE))) {
    found.add(doc, ['extends'], '测试工程没有直接 extends 根目录的 tsconfig.base.json', `写 "extends": "${path.relative(testDir, BASE).split(path.sep).join('/')}"`);
  }
  for (const key of [...Object.keys(FIXED), ...STRICT_FAMILY]) {
    if (key in options) found.add(doc, ['compilerOptions', key], `测试工程覆盖了 base 的 ${key}`, '删掉这一项，只在 tsconfig.base.json 里定');
  }
  const wants: [string, string][] = pkg.dir === UI ? [['module', 'esnext'], ['moduleResolution', 'bundler']] : [['module', 'nodenext'], ['moduleResolution', 'nodenext']];
  for (const [key, want] of wants) {
    const actual = options[key] ?? baseOptions[key];
    if (!same(actual, want)) found.add(doc, ['compilerOptions', key], `${key} 实际是 ${JSON.stringify(actual ?? null)}，应为 "${want}"`, `写 "${key}": "${want}"`, [BASE]);
  }
  const lib = expectedLib(pkg, packageOptions);
  if (lib !== undefined && !sameList(options['lib'], lib)) {
    found.add(doc, ['compilerOptions', 'lib'], `测试工程的 lib 要和包的 src 一样，恰好是 ${lib.join('、')}`, `写 "lib": ${JSON.stringify(lib)}`);
  }
  if (!sameList(options['types'], ['node'])) found.add(doc, ['compilerOptions', 'types'], '测试工程的 types 要是 ["node"]', '写 "types": ["node"]；node 类型只给测试，src 工程保持原样');
  const pathOption = (key: string, want: string, hint: string): void => {
    const value = options[key];
    if (typeof value !== 'string' || resolved(ctx, testDir, value) !== want) {
      found.add(doc, typeof value === 'string' ? ['compilerOptions', key] : ['compilerOptions'], `测试工程的 ${key} 要指向 ${want}，测试产物才落在 ${pkg.dir}/dist/test/`, hint);
    }
  };
  pathOption('rootDir', pkg.dir, '写 "rootDir": ".."');
  pathOption('outDir', `${pkg.dir}/dist`, '写 "outDir": "../dist"');
  const buildInfo = options['tsBuildInfoFile'];
  if (typeof buildInfo !== 'string') {
    found.add(doc, ['compilerOptions'], '测试工程没有 tsBuildInfoFile，会和 src 工程写同一个 dist/tsconfig.tsbuildinfo', '写 "tsBuildInfoFile": "../dist/test.tsbuildinfo"');
  } else {
    const target = resolved(ctx, testDir, buildInfo);
    if (!target.startsWith(`${pkg.dir}/dist/`) || target === `${pkg.dir}/dist/tsconfig.tsbuildinfo`) {
      found.add(doc, ['compilerOptions', 'tsBuildInfoFile'], `tsBuildInfoFile 要在 ${pkg.dir}/dist/ 下，且不能是 tsconfig.tsbuildinfo（那是 src 工程的）`, '写 "tsBuildInfoFile": "../dist/test.tsbuildinfo"');
    }
  }
  const refs = doc.value['references'];
  const list = Array.isArray(refs) ? refs : [];
  const dirs = referencedDirs(ctx, doc, testDir, new Set(byDir.keys()));
  if (!dirs.includes(pkg.dir)) found.add(doc, ['references'], '测试工程没有引用 src 工程', '写 "references": [{ "path": ".." }]');
  list.forEach((_ref, i) => {
    if (dirs[i] === undefined) found.add(doc, ['references', i], 'references 指向的不是工作区包', '删掉或改成包的目录');
  });
}

function checkPackage(ctx: CheckContext, pkg: WorkspacePackage, baseOptions: JsonRecord, byDir: ReadonlyMap<string, string>, found: Findings): void {
  const doc = load(ctx, `${pkg.dir}/tsconfig.json`, found, `${pkg.dir}/package.json`);
  if (doc === undefined) return;
  const options = record(doc.value['compilerOptions']);
  const extended = doc.value['extends'];
  const parents = typeof extended === 'string' ? [extended] : Array.isArray(extended) ? extended.filter((e: unknown) => typeof e === 'string') : [];
  if (!parents.some((parent) => path.resolve(ctx.root, pkg.dir, String(parent)) === path.resolve(ctx.root, BASE))) {
    found.add(doc, ['extends'], '没有直接 extends 根目录的 tsconfig.base.json', `写 "extends": "${path.relative(pkg.dir, BASE).split(path.sep).join('/')}"`);
  }
  for (const key of [...Object.keys(FIXED), ...STRICT_FAMILY]) {
    if (key in options) found.add(doc, ['compilerOptions', key], `包里覆盖了 base 的 ${key}`, '删掉这一项，只在 tsconfig.base.json 里定');
  }
  const wants: [string, string][] = pkg.dir === UI ? [['module', 'esnext'], ['moduleResolution', 'bundler']] : [['module', 'nodenext'], ['moduleResolution', 'nodenext']];
  for (const [key, want] of wants) {
    const actual = options[key] ?? baseOptions[key];
    if (!same(actual, want)) found.add(doc, ['compilerOptions', key], `${key} 实际是 ${JSON.stringify(actual ?? null)}，应为 "${want}"`, `写 "${key}": "${want}"`, [BASE]);
  }
  if (SHARED.includes(pkg.dir)) {
    if (!sameList(options['lib'], ['ES2023', 'WebWorker'])) found.add(doc, ['compilerOptions', 'lib'], '共用包的 lib 要恰好是 ES2023、WebWorker', '写 "lib": ["ES2023", "WebWorker"]');
    if (!sameList(options['types'], [])) found.add(doc, ['compilerOptions', 'types'], '共用包的 types 要是 []', '写 "types": []');
  }
  const hasProject = fs.existsSync(path.join(ctx.root, pkg.dir, TEST_PROJECT));
  const typesEmpty = SHARED.includes(pkg.dir) || pkg.dir === UI;
  const include = doc.value['include'];
  (Array.isArray(include) ? include : []).forEach((entry: unknown, i) => {
    if ((typesEmpty || hasProject) && namesTest(entry)) {
      found.add(doc, ['include', i], 'src 工程的 include 里有 test：测试要作为独立工程（test/tsconfig.json，带 node 类型），不和 src 同在一个工程', '这里只留 src；测试工程的写法见 11 第 1.2 节、tools/check/fixtures/tsconfig/pass');
    }
  });
  if (typesEmpty && !hasProject && hasTestSources(ctx, pkg)) {
    found.list.push({ rule: RULE, file: `${pkg.dir}/package.json`, line: 1, col: 1, message: `${pkg.dir}/test/ 有测试，却没有 ${pkg.dir}/${TEST_PROJECT}`, hint: '建测试工程：extends 根 base、types ["node"]、references [".."]；写法见 tools/check/fixtures/tsconfig/pass' });
  }
  if (hasProject) {
    checkTestProject(ctx, pkg, options, baseOptions, byDir, found);
    const manifestDoc = load(ctx, `${pkg.dir}/package.json`, found, `${pkg.dir}/package.json`);
    const script = record(pkg.manifest['scripts'])['test'];
    if (manifestDoc !== undefined && !(typeof script === 'string' && /\btsc -b test\b/.test(script))) {
      found.add(manifestDoc, typeof script === 'string' ? ['scripts', 'test'] : ['scripts'], 'npm test 脚本要先 tsc -b test：只写 tsc -b 编不到测试工程，跑的是旧的 dist/test', '写 "test": "tsc -b test && node --test …"');
    }
  }
  const deps = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    for (const name of Object.keys(record(pkg.manifest[field]))) if ([...byDir.values()].includes(name) && name !== pkg.name) deps.add(name);
  }
  const manifest = `${pkg.dir}/package.json`;
  const refs = referencedDirs(ctx, doc, pkg.dir, new Set(byDir.keys()));
  const refNames = new Set<string>();
  refs.forEach((dir, i) => {
    const name = dir === undefined ? undefined : byDir.get(dir);
    if (name === undefined) found.add(doc, ['references', i], 'references 指向的不是工作区包', '删掉或改成包的目录');
    else if (!deps.has(name)) found.add(doc, ['references', i], `references 有 ${name}，package.json 却没有声明依赖`, '在 package.json 里声明依赖，或删掉这条引用', [manifest]);
    else refNames.add(name);
  });
  for (const name of [...deps].filter((dep) => !refNames.has(dep)).sort()) {
    found.add(doc, ['references'], `package.json 依赖 ${name}，references 里没有它`, '在 references 里加上它的目录', [manifest]);
  }
}

export const check: CheckDefinition = {
  name: 'tsconfig',
  rules: [RULE],
  run(ctx) {
    const found = new Findings();
    const packages = listWorkspaces(ctx.root);
    const byDir = new Map(packages.map((pkg) => [pkg.dir, pkg.name]));
    const base = load(ctx, BASE, found, 'package.json');
    if (base !== undefined) checkBase(base, found);
    const baseOptions = record(base?.value['compilerOptions']);
    for (const pkg of packages) checkPackage(ctx, pkg, baseOptions, byDir, found);
    const root = load(ctx, 'tsconfig.json', found, 'package.json');
    if (root !== undefined) {
      const testDirs = packages.map((p) => p.dir).filter((dir) => fs.existsSync(path.join(ctx.root, dir, TEST_PROJECT))).map((dir) => `${dir}/test`);
      const refs = referencedDirs(ctx, root, '.', new Set([...byDir.keys(), ...testDirs]));
      refs.forEach((dir, i) => {
        if (dir === undefined) found.add(root, ['references', i], '根 tsconfig.json 引用的不是工作区包或测试工程', '删掉这条引用');
      });
      for (const pkg of packages.filter((p) => !refs.includes(p.dir))) {
        found.add(root, ['references'], `根 tsconfig.json 没有引用 ${pkg.dir}，tsc -b 不会编译它`, `加上 { "path": "${pkg.dir}" }`, [`${pkg.dir}/package.json`]);
      }
      for (const dir of testDirs.filter((d) => !refs.includes(d))) {
        found.add(root, ['references'], `根 tsconfig.json 没有引用 ${dir}，tsc -b 不会编译这个包的测试`, `加上 { "path": "${dir}" }`, [`${dir}/tsconfig.json`]);
      }
    }
    return found.list;
  },
};

if (import.meta.main) process.exitCode = await main(check);
