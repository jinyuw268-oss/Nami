// 打包用的平台清单只许相对路径（11 第 9.3 节第 5 步；12 的 P1-24）：拷平台清单进应用包之前先查，见到绝对路径就失败。
// 开发清单（npm run dev:shell 用）才可以写工作树外的绝对路径，比如工具链里的 Node 26.13.0；它不能带进应用包，
// 否则装在别人电脑上的应用会去找开发机上的路径。
// 管的是 06b 第 9 节写明“相对应用根目录”的三个字段：runtime.node、runtime.service、helper.executable。
// shell.program、launchCommand、sandbox 各清单里写的是系统自己的位置（/bin/zsh、/System），本来就是绝对路径，不在这一条里；
// 哪些字段算“路径”写在这里，范围若要改（比如连 browser.executablePath 也查）由架构师定。
import fs from 'node:fs';
import path from 'node:path';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import type { BundleConfig } from './config.js';

type Layout = BundleConfig['layout'];

// 斜杠或反斜杠开头（含 UNC）、~ 开头、盘符、带协议的网址（file:// 之类）。
const ABSOLUTE = /^(?:[\\/]|~|[A-Za-z]:[\\/]|[A-Za-z][A-Za-z0-9+.-]*:\/\/|file:)/;

function isAbsolutePath(value: string): boolean {
  return ABSOLUTE.test(value);
}

function escapesApp(value: string): boolean {
  return value.split(/[\\/]/).includes('..');
}

/** 应用包里的程序位置：路径要相对应用包目录，并且与打包配置的布局（11 第 9.2 节）一致。 */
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
 * 拷贝项里平台清单的源文件：在就读、校验、查路径；不在不归这里管（拷贝时“必需的资源不在”会报），copies 里没有这一项也不报（布局检查会报）。
 * 清单读不出或过不了 protocol 的校验也算失败：一份读不懂的清单不该进应用包。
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
    // 预期失败：文件在但读不了（权限一类）。
    return { ok: false, reason: `读不了平台清单 ${item.from}：${error instanceof Error ? error.message : String(error)}` };
  }
  return checkPlatformText(text, config.layout, item.from);
}

/** 一份平台清单的文本：过 protocol 的校验、三个字段没有路径问题。`label` 写进说明（源文件的相对路径，或包里的位置）。check:release 对包里的那份再核一次（11 第 3.3 节）。 */
export function checkPlatformText(text: string, layout: Layout, label: string): { ok: true } | { ok: false; reason: string } {
  const parsed = parseJson(text, platformManifest);
  if (!parsed.ok) {
    return { ok: false, reason: `平台清单 ${label} 没通过 protocol 的校验：${parsed.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}` };
  }
  const problems = platformPathProblems(parsed.value, layout);
  if (problems.length > 0) return { ok: false, reason: `平台清单 ${label} 不能打进应用包：${problems.join('；')}` };
  return { ok: true };
}
