// Type of inspection (in check:promises, check:injected Common: All in the range ts Put the file in one.ts.Program Use the type of checker.
// Section 3.1 reads "by package"tsconfig Build program; here a program loads all the bags because these checks only ask "Is this expression of type?"Promise",
// "This name means not global." It doesn't need to be a different compilation option.lib Remove ES2023 Add DOM, types Just play node).
// The name of the area bag.paths Directly to the bags.src/index.ts So, you don't depend on it.dist Has it been compiled or not?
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
  // The grammatical tree for the file in the range (relative to the path of the repository root); the given in the program undefined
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
