// I-10 默认档的高风险类先问（01 第 10 节；05 第 4.3 节档位表）：policy.decided 的 mode 为 workspace_auto 时，类别或任一动作的类别
// 属于 六类或 auto_exec_config 的，判定不是 allow，除非带 grantId 或 approvalId。草稿区、系统临时目录的写入归 fs_write，本来不在其内。
// 暂定： 六类取 05 第 4.3 节默认档为“先问”、依据写 的那几格，加 self_permission（05 第 3.3 节标、4.2 节不看授权就问）
// mode 取这个 Agent 的有效档位（不是 globalMode）；rule 为 allow.net_all 的（命令渠道开着 netAllowAll 时放行网站，05 第 4.3 节）不算违规，与 01 的字面有出入，列给架构师。
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { categoriesOf, text } from './lookup.js';

const ASK_FIRST: ReadonlySet<string> = new Set([
  'fs_outside', 'fs_delete', 'discard_changes', 'site', 'program_install', 'download_program', 'net_direct',
  'secrets', 'system_config', 'self_permission', 'mcp_connect', 'mcp_write', 'plugin_tool', 'send', 'publish', 'submit',
  'auto_exec_config',
]);

export const invariant: InvariantCheck = {
  id: 'I-10',
  check(record) {
    const violations: Violation[] = [];
    let checked = 0;
    for (const event of record.events) {
      if (event.type !== 'policy.decided' || text(event, 'mode') !== 'workspace_auto') continue;
      checked += 1;
      if (text(event, 'decision') !== 'allow' || text(event, 'grantId') !== undefined || text(event, 'approvalId') !== undefined) continue;
      if (text(event, 'rule') === 'allow.net_all') continue;
      const risky = categoriesOf(event).filter((category) => ASK_FIRST.has(category));
      if (risky.length > 0) violations.push({ seq: event.seq, message: `默认档直接放行了 ${risky.join('、')}，没带 grantId 或 approvalId`, basis: [] });
    }
    return { checked, violations };
  },
};
