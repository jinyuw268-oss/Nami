// I-10 The default slot high-risk category is first asked (01 § 10; 05 § 4.3 slotting table): policy.decided It's...mode Yes workspace_auto, category or category of any action
// Category 6 or auto_exec_config No, I'm not.allow Unless you have it.grantId or approvalId...draft area, write-in of the provisional catalogue of systems fs_write It wasn't in there.
// *Preliminary: Category 6 takes 05 Section 4.3 default file "Question first", based on the number of cells written, plus self_permission (05 No. 3.3 node, Section 4.2 is not subject to authorization)
// mode Take this.Agent valid slot (no)globalMode); rule Yes allow.net_all The channel is open.netAllowAll Time release website, 05 Section 4.3) is not a violation, it is a letter-in-law with 01, listed to the architect.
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
