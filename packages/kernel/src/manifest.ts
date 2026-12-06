// Validation of the internal plugin and test double list (02 Article 2, 5 and requires...the remaining articles of the third party plugin ()engines, entry,
// Capability, event statement, package limitation) with installation at stage 8. Return to all problems without error (CR-06).
import type { PluginManifest } from '@product/contracts';
import { isPointId, isSlotId, SUPPORTED_CONTRIBUTION_VERSION } from './registry.js';

const BUILTIN_ID = /^(?:builtin|test)\.[a-z][a-z0-9-]*$/;
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const CONTRIBUTION_ID = /^[a-z][a-z0-9_.-]{0,63}$/;

export function checkBuiltinManifest(manifest: PluginManifest): string[] {
  const problems: string[] = [];
  if (!BUILTIN_ID.test(manifest.id)) problems.push(`标识 ${manifest.id} 不合内置插件的写法：builtin.<名字> 或 test.<名字>，名字以小写字母开头（02 第 2.1 节）`);
  if (!SEMVER.test(manifest.version)) problems.push(`版本 ${manifest.version} 不是语义化版本（02 第 2.1 节）`);

  const slots = new Set<string>();
  const points = new Set<string>();
  manifest.contributes.forEach((item, index) => {
    const at = `contributes[${index}]`;
    if (item.version !== SUPPORTED_CONTRIBUTION_VERSION) problems.push(`${at} 的接口版本 ${item.version} 不受支持（现在只有 ${SUPPORTED_CONTRIBUTION_VERSION}）`);
    if (item.kind === 'slot') {
      if (!isSlotId(item.slot)) problems.push(`${at} 的位置 ${String(item.slot)} 不在登记表里（02 第 5.1 节）`);
      else if (slots.has(item.slot)) problems.push(`${at} 重复声明位置 ${item.slot}`);
      slots.add(item.slot);
      return;
    }
    if (!isPointId(item.point)) problems.push(`${at} 的扩展点 ${String(item.point)} 不在登记表里（02 第 5.1 节）`);
    if (!CONTRIBUTION_ID.test(item.id)) problems.push(`${at} 的贡献标识写法不对：小写字母开头，只含小写字母、数字、下划线、点、短横线，不超过 64 个字符`);
    const key = `${item.point}/${item.id}`;
    if (points.has(key)) problems.push(`${at} 的贡献标识 ${item.id} 在扩展点 ${item.point} 里重复`);
    points.add(key);
  });

  for (const slot of manifest.requires ?? []) {
    if (!isSlotId(slot)) problems.push(`requires 里的位置 ${String(slot)} 不在登记表里（02 第 5.1 节）`);
  }
  return problems;
}
