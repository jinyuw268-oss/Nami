// check:access（11 第 3.2 节；规则 CR-10；10 的 SR-30、SR-51）：只有指定模块能碰指定东西，允许的位置写在 tools/check/access.json。
//   sqlite：引用 node:sqlite（import、export from、import()、require、类型里的 import）。
//   journal-file：字符串（含模板字符串的各段）里出现 journal-<数字>.db 文件名，或 INSERT INTO events（不分大小写）。
//   envelope：构造 EventEnvelope，即对象字面量同时带 seq 和 hash 两个属性（含简写、带引号的键），且 seq 的类型是数。
//   stdio：取 process 的 stdin、stdout、stderr（属性、按键、解构，以及从 node:process 具名导入）；认 process 靠类型（NodeJS.Process），
//          所以起了别名的也认，子进程的 child.stdout、局部变量起名 process 的不认。
//   secret-*：SecretStore 的 use、findByDigest、readPluginSecret（调用、取出、解构）；认 SecretStore 靠类型名。
// 范围是 packages/ 下的.ts、.tsx（含 test/）；tools/ 不查（CR-10：tools/ 只读校验除外）。没有豁免清单，改 access.json 要架构师同意。
import ts from 'typescript';
import { isTsFile } from './lib/ast.js';
import { lineColAt } from './lib/files.js';
import { collectImports } from './lib/imports.js';
import { isRecord, parseJsonObject } from './lib/json.js';
import { analyse } from './lib/program.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

export const ACCESS_LIST = 'tools/check/access.json';

type RuleName = 'sqlite' | 'journal-file' | 'envelope' | 'stdio' | 'secret-use' | 'secret-find-by-digest' | 'secret-read-plugin-secret';

const WHAT: Readonly<Record<RuleName, string>> = {
  sqlite: '引用了 node:sqlite',
  'journal-file': '字符串里有事实库的文件名或 INSERT INTO events',
  envelope: '构造了 EventEnvelope（对象字面量同时带 seq 和 hash）',
  stdio: '读写了本机服务的标准输入输出',
  'secret-use': '用了 SecretStore.use',
  'secret-find-by-digest': '用了 SecretStore.findByDigest',
  'secret-read-plugin-secret': '用了 SecretStore.readPluginSecret',
};
const RULE_NAMES = Object.keys(WHAT).sort() as RuleName[];
const SECRET_METHODS: ReadonlyMap<string, RuleName> = new Map([
  ['use', 'secret-use'], ['findByDigest', 'secret-find-by-digest'], ['readPluginSecret', 'secret-read-plugin-secret'],
]);
const STDIO: ReadonlySet<string> = new Set(['stdin', 'stdout', 'stderr']);
const JOURNAL_TEXT: readonly RegExp[] = [/journal-\d+\.db/, /\binsert\s+into\s+events\b/i];

type Allow = Readonly<Record<RuleName, readonly string[]>>;

// 信封的 seq 是数；protocol 里 object({ seq: positive, hash: … }) 那样的格式定义不是构造信封。
function isNumberLike(type: ts.Type): boolean {
  if (type.isUnion()) return type.types.every(isNumberLike);
  return (type.flags & ts.TypeFlags.NumberLike) !== 0;
}

// 读清单：{ "rules": { <规则>: { "allow": ["packages/…/"], "ref": "<出处>" } } }，七条规则一条不少、一条不多。
function loadList(ctx: CheckContext, found: RawFinding[]): Allow | undefined {
  const complain = (at: { line: number; col: number }, message: string, hint: string): void => {
    found.push({ rule: 'CR-10', file: ACCESS_LIST, ...at, message, hint });
  };
  if (!ctx.allFiles().includes(ACCESS_LIST)) {
    complain({ line: 1, col: 1 }, `没有 ${ACCESS_LIST}`, `建这个文件，七条规则各写 allow 和 ref：${RULE_NAMES.join('、')}（11 第 3.2 节）`);
    return undefined;
  }
  const parsed = parseJsonObject(ACCESS_LIST, ctx.readText(ACCESS_LIST));
  if (!parsed.ok) {
    complain(parsed, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON');
    return undefined;
  }
  const rules = parsed.doc.value['rules'];
  if (!isRecord(rules)) {
    complain({ line: 1, col: 1 }, '要有 rules 对象', `照 11 第 3.2 节写七条规则：${RULE_NAMES.join('、')}`);
    return undefined;
  }
  const allow: Partial<Record<RuleName, string[]>> = {};
  const before = found.length;
  for (const name of Object.keys(rules).sort()) {
    if (!(RULE_NAMES as string[]).includes(name)) complain(parsed.doc.positionOf(['rules', name]), `不认识的规则 ${name}`, `只有这七条：${RULE_NAMES.join('、')}`);
  }
  for (const name of RULE_NAMES) {
    const entry = rules[name];
    if (entry === undefined) {
      complain({ line: 1, col: 1 }, `少了规则 ${name}`, '补上这一条的 allow 和 ref；不许的话 allow 也要写出来');
      continue;
    }
    const paths = isRecord(entry) ? entry['allow'] : undefined;
    const ref = isRecord(entry) ? entry['ref'] : undefined;
    const good = Array.isArray(paths) && paths.every((p: unknown) => typeof p === 'string' && p.startsWith('packages/') && p.endsWith('/'));
    if (!good || typeof ref !== 'string' || ref === '') {
      complain(parsed.doc.positionOf(['rules', name]), `规则 ${name} 要有 allow（packages/ 下、以 / 结尾的目录）和非空的 ref`, '补全这一条：allow 是允许的目录，ref 是出处');
    } else {
      allow[name] = paths.filter((p: unknown): p is string => typeof p === 'string');
    }
  }
  return found.length > before ? undefined : (allow as Allow);
}

function scanFile(checker: ts.TypeChecker, source: ts.SourceFile, file: string, text: string, allowed: (rule: RuleName) => boolean): RawFinding[] {
  const found: RawFinding[] = [];
  const add = (rule: RuleName, at: { line: number; col: number }): void => {
    if (allowed(rule)) return;
    found.push({ rule: 'CR-10', file, ...at, message: WHAT[rule], hint: `这件事只许在 ${ACCESS_LIST} 的 ${rule} 一条列的位置做（11 第 2.2 节 CR-10）` });
  };
  const at = (node: ts.Node): { line: number; col: number } => lineColAt(text, node.getStart(source));
  const typeName = (node: ts.Node): string | undefined => {
    const type = checker.getTypeAtLocation(node);
    return (type.aliasSymbol ?? type.getSymbol())?.getName();
  };
  const member = (target: ts.Node, name: string, where: ts.Node): void => {
    const secret = SECRET_METHODS.get(name);
    if (secret !== undefined && typeName(target) === 'SecretStore') add(secret, at(where));
    else if (STDIO.has(name) && typeName(target) === 'Process') add('stdio', at(where));
  };
  const keyName = (name: ts.PropertyName | ts.BindingName | undefined): string | undefined =>
    name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;

  for (const ref of collectImports(file, text)) if (ref.specifier === 'node:sqlite') add('sqlite', { line: ref.line, col: ref.col });
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (JOURNAL_TEXT.some((pattern) => pattern.test(node.text))) add('journal-file', at(node));
    } else if (ts.isObjectLiteralExpression(node)) {
      const props = new Map<string, ts.Node>();
      for (const p of node.properties) {
        if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) continue;
        const name = keyName(p.name);
        if (name !== undefined) props.set(name, p.name);
      }
      const seq = props.get('seq');
      if (seq !== undefined && props.has('hash') && isNumberLike(checker.getTypeAtLocation(seq))) add('envelope', at(node));
    } else if (ts.isPropertyAccessExpression(node)) {
      member(node.expression, node.name.text, node.name);
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
      member(node.expression, node.argumentExpression.text, node.argumentExpression);
    } else if (ts.isObjectBindingPattern(node)) {
      for (const element of node.elements) {
        const name = keyName(element.propertyName ?? element.name);
        if (name !== undefined) member(node, name, element);
      }
    } else if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && ['node:process', 'process'].includes(node.moduleSpecifier.text)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const spec of bindings.elements) if (STDIO.has((spec.propertyName ?? spec.name).text)) add('stdio', at(spec));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export const check: CheckDefinition = {
  name: 'access',
  rules: ['CR-10'],
  run(ctx) {
    const found: RawFinding[] = [];
    const allow = loadList(ctx, found);
    if (allow === undefined) return found;
    const targets = ctx.files.filter((file) => file.startsWith('packages/') && isTsFile(file) && !file.endsWith('.d.ts'));
    if (targets.length === 0) return found;
    const analysis = analyse(ctx, ['packages/']);
    for (const file of targets) {
      const source = analysis.sourceOf(file);
      if (source === undefined) throw new Error(`程序里没有 ${file}`);
      found.push(...scanFile(analysis.checker, source, file, ctx.readText(file), (rule) => allow[rule].some((dir) => file.startsWith(dir))));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
