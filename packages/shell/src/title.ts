// Window title controlled by the shell (02 Section 9.2, 10)SR-32 Section 9.6: Page cannot be changed.
// When the protected position is occupied by non-self-banded components, the identifier is placed at the top.11 Say the page title does not follow the window title (page-title-updated Lee.preventDefault),
// 10 The words "page title can only follow back"; press 11 to get more strict: page title is not shown at all.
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
