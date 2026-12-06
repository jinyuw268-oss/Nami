// 要类型的检查（check:promises、check:injected）共用：把范围内的全部 .ts 文件放进一个 ts.Program，用它的类型检查器。
// 11 第 3.1 节写“按各包 tsconfig 建程序”；这里一个程序装下所有包，因为这两个检查只问“这个表达式的类型是不是 Promise”、
// “这个名字指的是不是全局”，用不着各包不同的编译选项（lib 取 ES2023 加 DOM，types 只放 node）。
// 工作区包的名字用 paths 直接指向各包的 src/index.ts，所以不依赖 dist 是否已经编译。
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isTsFile } from './ast.js';
import { repoRoot, underAny } from './files.js';
import type { CheckContext } from './report.js';
import { listWorkspaces } from './workspace.js';

export interface Analysis {
  program: ts.Program;
  checker: ts.TypeChecker;
  // 范围内的文件（相对仓库根的路径）对应的语法树；不在程序里的给 undefined
  sourceOf(file: string): ts.SourceFile | undefined;
}

function workspacePaths(root: string): Record<string, string[]> {
  if (!fs.existsSync(path.join(root, 'package.json'))) return {};
  const mapped: Record<string, string[]> = {};
  for (const pkg of listWorkspaces(root)) {
    const entry = path.join(root, pkg.dir, 'src', 'index.ts');
    if (fs.existsSync(entry)) mapped[pkg.name] = [entry];
  }
  return mapped;
}

export function analyse(ctx: CheckContext, scope: readonly string[]): Analysis {
  const names = ctx.allFiles().filter((file) => underAny(file, scope) && isTsFile(file));
  const typeRoots = [...new Set([ctx.root, repoRoot].map((dir) => path.join(dir, 'node_modules', '@types')))].filter((dir) => fs.existsSync(dir));
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2023,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    resolveJsonModule: true,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: ['node'],
    typeRoots,
    paths: workspacePaths(ctx.root),
  };
  const program = ts.createProgram({ rootNames: names.map((file) => path.join(ctx.root, file)), options });
  return {
    program,
    checker: program.getTypeChecker(),
    sourceOf: (file) => program.getSourceFile(path.join(ctx.root, file)),
  };
}
