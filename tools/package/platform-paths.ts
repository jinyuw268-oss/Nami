// The list of platforms to be packed is only a relative path (11) Section 9.3 5 steps; 12 P1-24: The copying of the platform list fails to see the absolute path before it goes into the package.
// Develop List (info-)npm run dev:shell It's a way to write the absolute path outside the work tree, like in the tool chain.Node 26.13.0; it cannot be brought into the application kit,
// Otherwise, the application on someone else's computer will find a path on the developer.
// What's the matter?06b Section 9 states three fields of the "Relative application root directory": runtime.node, runtime.service, helper.executable.
// shell.program, launchCommand, sandbox The lists are for the system's own location (/bin/zsh,/System (a) It is an absolute path, not in this article;
// Which fields are "paths" written here, and the scope is changed.browser.executablePath The project is being conducted by the architect.
import fs from 'node:fs';
import path from 'node:path';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import type { BundleConfig } from './config.js';

type Layout = BundleConfig['layout'];

// Start of slash or back slash (includes UNC) ~ Start, disc, protocol address (file://I'm not sure.
const ABSOLUTE = /^(?:[\\/]|~|[A-Za-z]:[\\/]|[A-Za-z][A-Za-z0-9+.-]*:\/\/|file:)/;

function isAbsolutePath(value: string): boolean {
  return ABSOLUTE.test(value);
}

function escapesApp(value: string): boolean {
  return value.split(/[\\/]/).includes('..');
}

/** Application of the program position in the package: Path to apply the package directory relative to the layout of the package configuration (11 Section 9.2).*/
export function platformPathProblems(manifest: PlatformManifest, layout: Layout): string[] {
  const problems: string[] = [];
  const fields: ReadonlyArray<{ name: string; value: string; layoutValue: string; exact: boolean }> = [
    { name: 'runtime.node', value: manifest.runtime.node, layoutValue: layout.node, exact: true },
    { name: 'runtime.service', value: manifest.runtime.service, layoutValue: layout.service, exact: false },
    { name: 'helper.executable', value: manifest.helper.executable, layoutValue: layout.helper, exact: true },
  ];
  for (const field of fields) {
    if (isAbsolutePath(field.value)) {
      problems.push(`${field.name} 写的是绝对路径 ${field.value}：打包用的平台清单只许相对应用包目录写（Z-381；开发清单才可以写绝对路径）`);
      continue;
    }
    if (escapesApp(field.value)) {
      problems.push(`${field.name} 的路径 ${field.value} 带 ..，会跳出应用包`);
      continue;
    }
    const placed = field.exact ? field.value : path.posix.dirname(field.value);
    if (placed !== field.layoutValue) {
      problems.push(`${field.name} 是 ${field.value}，与打包配置的布局不一致（布局里是 ${field.layoutValue}；11 第 9.2 节）`);
    }
  }
  return problems;
}

const RESOURCES = 'Contents/Resources/';

/**
 * Source document for the list of platforms in the copy: in the book, check, check the path; not in the non-location (when the copy is made, "the necessary resources are not available" will report), copies There's no one in there that's not going to report.
 * I can't read the list or get past it.protocol The verification was a failure: a list that could not be read should not be in the application package.
 */
export function checkPlatformManifest(root: string, config: BundleConfig): { ok: true } | { ok: false; reason: string } {
  const target = config.layout.platform.startsWith(RESOURCES) ? config.layout.platform.slice(RESOURCES.length) : undefined;
  const item = target === undefined ? undefined : config.copies.find((copy) => copy.to === target);
  if (item === undefined) return { ok: true };
  const file = path.join(root, item.from);
  if (!fs.existsSync(file)) return { ok: true };
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    // Expected failure: documents are in sight but not readable (permission category).
    return { ok: false, reason: `读不了平台清单 ${item.from}：${error instanceof Error ? error.message : String(error)}` };
  }
  return checkPlatformText(text, config.layout, item.from);
}

/** Text of a platform list: past protocol The verification of the three fields has no path problems.`label`Write a description (relative path of the source file, or location in the package).check:release Re-approve the package.*/
export function checkPlatformText(text: string, layout: Layout, label: string): { ok: true } | { ok: false; reason: string } {
  const parsed = parseJson(text, platformManifest);
  if (!parsed.ok) {
    return { ok: false, reason: `平台清单 ${label} 没通过 protocol 的校验：${parsed.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}` };
  }
  const problems = platformPathProblems(parsed.value, layout);
  if (problems.length > 0) return { ok: false, reason: `平台清单 ${label} 不能打进应用包：${problems.join('；')}` };
  return { ok: true };
}
