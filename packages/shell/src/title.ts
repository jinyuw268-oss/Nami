// 窗口标题由外壳控制（02 第 9.2 节、10 的 SR-32、11 第 9.6 节）：页面改不了。
// 受保护位置由非自带部件担任时，标识放在最前面。11 说页面标题不跟随窗口标题（page-title-updated 里 preventDefault），
// 10 的措辞是“页面标题只能跟在后面”；按 11 取更严的：页面标题完全不显示。
import type { ComponentsReport } from '@product/protocol';

const MAX_MARK_CHARS = 80;

export function windowTitle(productName: string, report: ComponentsReport | undefined): string {
  if (report === undefined) return productName;
  const foreign = report.components.filter((entry) => entry.protected && !entry.builtin);
  if (foreign.length === 0) return productName;
  const names = foreign.map((entry) => `${entry.slot}（${entry.plugin}）`).join('、');
  const clipped = names.length > MAX_MARK_CHARS ? `${names.slice(0, MAX_MARK_CHARS)}…` : names;
  return `⚠ 非自带部件担任受保护位置：${clipped} — ${productName}`;
}
