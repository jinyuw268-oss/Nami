// 判定函数 decide（05 第 4.2 节）：归类 → 逐个动作按底线、上限、档位表、批准与授权算结果 → 取最严的 → 生成选项和给模型的说明。
// 纯函数：不读时钟、不用随机数、不做 I/O，同样的输入永远得到同样的输出（4.1）。
import type { AgentId, ApprovalId, ApprovalMode, ApprovalRequest, GrantId, PolicyDecision, RuleCode, TaskId } from '@product/protocol';
import type { PolicyInput, PolicyVerdict, PolicyView } from '@product/contracts';
import { RULE_CODE_LABELS } from '@product/protocol';
import { askFor } from './ask.js';
import { classifyCall, classifyInterception, type CallContext } from './classify/call.js';
import type { Found } from './classify/found.js';
import { CATEGORY_RULE, MODE_TABLE, OUTWARD, type Cell } from './data.js';
import { findGrant, type Who } from './grants.js';
import { addressKind, isLoopbackName, normalizeHost } from './site.js';

interface Result { readonly decision: PolicyDecision; readonly rule: RuleCode; readonly grantId?: GrantId; readonly approvalId?: ApprovalId }
interface Once { readonly approvalId: ApprovalId; readonly request: ApprovalRequest }

const MODE_RANK: Readonly<Record<ApprovalMode, number>> = { read_only: 0, workspace_auto: 1, full_access: 2 };
const SEVERITY: Readonly<Record<PolicyDecision, number>> = { allow: 0, ask: 1, handover: 2, deny: 3 };
const GUARDED: Readonly<Record<ApprovalMode, Cell>> = { read_only: 'deny', workspace_auto: 'ask', full_access: 'allow' };

/** 有效档位：全局档位与这个 Agent 的上限取较严（2.2）。 */
export const effectiveMode = (view: PolicyView): ApprovalMode =>
  MODE_RANK[view.ceiling.maxMode] < MODE_RANK[view.mode] ? view.ceiling.maxMode : view.mode;

const sameAction = (a: Found['action'], b: Found['action']): boolean => a.category === b.category && JSON.stringify(a.target) === JSON.stringify(b.target);

// 本调用可用的“只这一次”批准（6.4）：重跑按 retryOf、工具、参数摘要、Agent、委派对上；派发前按调用；拦截按那条拦截
function onceFor(input: PolicyInput, view: PolicyView): Once | undefined {
  const { subject } = input;
  return view.onceApprovals.find(({ request }) => {
    if (request.agentId !== undefined && request.agentId !== input.agentId) return false;
    if (subject.kind === 'tool_call') {
      return subject.retryOf !== undefined && request.toolCallId === subject.retryOf && request.call?.tool === subject.tool
        && request.call.argsHash === subject.argsHash && request.call.assignmentId === input.assignmentId;
    }
    if (subject.kind === 'dispatch') return request.toolCallId === subject.toolCallId && request.subject.kind === 'tool_call';
    if (subject.kind === 'interception') return request.subject.kind === 'interception' && request.subject.seq === subject.record.seq;
    return false;
  });
}

function covers(once: Once, found: Found, input: PolicyInput): boolean {
  const items = once.request.action.items;
  return input.subject.kind === 'tool_call' ? items.some((i) => sameAction(i, found.action)) : items.some((i) => i.category === found.action.category);
}

function classify(input: PolicyInput, at: CallContext): Found[] {
  const { subject } = input;
  switch (subject.kind) {
    case 'tool_call': return classifyCall(subject, at);
    case 'dispatch': return classifyCall(subject.call, at, subject.signals);
    case 'interception': return classifyInterception(subject.record, subject.call, at);
    case 'mcp_connect':
      return [{ action: { category: 'mcp_connect', target: { kind: 'mcp', serverId: subject.serverId }, recognizedBy: 'fact', evidence: [`首次连接 ${subject.summary}`] }, mcpServer: subject.serverId, configHash: subject.configHash }];
  }
}

function outsideCeiling(found: Found, view: PolicyView): boolean {
  const { ceiling } = view;
  if (found.layer !== undefined && !ceiling.layers.includes(found.layer)) return true;
  if (found.app !== undefined && ceiling.apps !== 'any' && !ceiling.apps.some((a) => a.id === found.app?.id)) return true;
  return found.mcpServer !== undefined && ceiling.mcpServers !== 'any' && !ceiling.mcpServers.includes(found.mcpServer);
}

// 网站：解析到本机、私有、链路本地地址时按地址另判（5.2）；代理渠道在设置“命令联网：全部允许”（exec.netAllowAll）开着时放行
function siteFirst(found: Found, view: PolicyView, who: Who): Result | undefined {
  const { target } = found.action;
  if (target.kind !== 'site' || found.site === undefined) return undefined;
  const resolved = found.site.resolved === undefined ? undefined : normalizeHost(found.site.resolved);
  if (resolved !== undefined && resolved !== target.host && addressKind(resolved) !== 'public') {
    const exact = findGrant(view.grants, { ...found, action: { ...found.action, target: { ...target, host: resolved } } }, who);
    if (exact !== undefined && exact.matcher.kind === 'site' && exact.matcher.rule.host === resolved) return { decision: 'allow', rule: 'allow.list', grantId: exact.grantId };
    return addressKind(resolved) === 'private' ? { decision: 'ask', rule: 'C-40.3' } : { decision: 'deny', rule: 'design.local_address' };
  }
  if (found.site.channel === 'proxy' && view.netAllowAll) return { decision: 'allow', rule: 'allow.net_all' };
  if (found.site.channel === 'browser' && isLoopbackName(target.host)) return { decision: 'allow', rule: 'allow.list' };
  return undefined;
}

function judge(found: Found, input: PolicyInput, view: PolicyView, once: Once | undefined, mode: ApprovalMode): Result {
  const { category } = found.action;
  const who: Who = { agentId: input.agentId, rootTaskId: input.rootTaskId };
  if (found.rule === 'never_app' || found.rule === 'scheme') return { decision: 'deny', rule: found.rule };
  if (category === 'catastrophic' || category === 'product_protected') return { decision: 'deny', rule: CATEGORY_RULE[category] };
  if (category === 'payment') return { decision: 'handover', rule: 'C-41.payment' };
  if (found.deny === true) return { decision: 'deny', rule: CATEGORY_RULE[category] };
  if (outsideCeiling(found, view)) return { decision: 'deny', rule: 'ceiling' };
  const site = siteFirst(found, view, who);
  if (site !== undefined && site.decision !== 'allow') return site;
  if (site !== undefined && mode !== 'full_access') return site;
  const row = MODE_TABLE[category];
  const cell = found.guarded === true ? GUARDED[mode] : row[mode];
  const hardened = mode === 'full_access' && OUTWARD.has(category) && view.settings.hardening.fullAccessExpiry;
  if (cell === 'deny') return { decision: 'deny', rule: mode === 'read_only' ? 'mode.read_only' : CATEGORY_RULE[category] };
  if (cell === 'handover') return { decision: 'handover', rule: CATEGORY_RULE[category] };
  if (cell === 'allow' && !hardened) {
    const defaultAsks = (found.guarded === true ? GUARDED.workspace_auto : row.workspace_auto) !== 'allow';
    return { decision: 'allow', rule: mode === 'full_access' && defaultAsks ? 'allow.full_access' : 'allow.base' };
  }
  const rule: RuleCode = hardened ? 'hardening.outward' : found.rule === 'outward_app' ? 'outward_app' : CATEGORY_RULE[category];
  if (category === 'self_permission') return { decision: 'ask', rule };
  if (once !== undefined && covers(once, found, input)) return { decision: 'allow', rule: 'allow.once', approvalId: once.approvalId };
  const grant = findGrant(view.grants, found, who);
  if (grant !== undefined) return { decision: 'allow', rule: grant.kind === 'site' ? 'allow.list' : 'allow.grant', grantId: grant.grantId };
  return { decision: 'ask', rule };
}

function agentText(decision: PolicyDecision, rule: RuleCode): string {
  const why = RULE_CODE_LABELS[rule];
  switch (decision) {
    case 'allow': return `已放行：${why}`;
    case 'ask': return `等待批准：${why}`;
    case 'deny': return `被拒绝：${why}`;
    case 'handover': return `交给用户本人完成：${why}`;
  }
}

export interface SiteQuery {
  readonly agentId: AgentId; readonly rootTaskId: TaskId; readonly channel: 'browser' | 'proxy';
  readonly scheme: string; readonly host: string; readonly port: number; readonly resolved?: string;
}

/** 浏览器每个请求、代理每个连接（5.2）：只按网站判，不问的一律当作不放行，不写事件。 */
export function decideSite(q: SiteQuery, view: PolicyView): PolicyDecision {
  const host = normalizeHost(q.host);
  if (view.productEndpoints.some((e) => normalizeHost(e.host) === host && e.port === q.port)) return 'deny';
  if (q.channel === 'browser' && q.scheme !== 'http' && q.scheme !== 'https') return 'deny';
  const found: Found = {
    action: { category: 'site', target: { kind: 'site', host, port: q.port, scheme: q.scheme }, recognizedBy: 'fact', evidence: [`访问 ${host}`] },
    layer: q.channel === 'browser' ? 'browser' : 'fs', site: q.resolved === undefined ? { channel: q.channel } : { channel: q.channel, resolved: q.resolved },
  };
  const input: PolicyInput = { agentId: q.agentId, rootTaskId: q.rootTaskId, subject: { kind: 'mcp_connect', serverId: 'mcp_-', configHash: '-', summary: '-' } };
  return judge(found, input, view, undefined, effectiveMode(view)).decision;
}

export function decide(input: PolicyInput, view: PolicyView): PolicyVerdict {
  const mode = effectiveMode(view);
  const retry = input.subject.kind === 'tool_call' && input.subject.retryOf !== undefined;
  // fullAccess 只跟有效档位走。批准后出沙箱重跑仍算默认档，数据目录和安装位置继续直接拒绝。
  const at: CallContext = {
    workspace: view.workspace, scratch: view.scratch, machine: view.machine, platform: view.platform, grants: view.grants,
    productEndpoints: view.productEndpoints, who: { agentId: input.agentId, rootTaskId: input.rootTaskId },
    outsideSandbox: mode === 'full_access' || retry, fullAccess: mode === 'full_access',
    readOnlyPluginTools: view.settings.readOnlyPluginTools,
  };
  const found = classify(input, at);
  if (found.length === 0) found.push({ action: { category: 'unknown', target: { kind: 'none' }, recognizedBy: 'none', evidence: ['认不出'] } });
  const once = onceFor(input, view);
  if (once !== undefined && input.subject.kind === 'tool_call') {
    const layer = found[0]?.layer;
    for (const item of once.request.action.items) {
      if (!found.some((f) => sameAction(f.action, item))) found.push(layer === undefined ? { action: item } : { action: item, layer });
    }
  }
  const results = found.map((f) => judge(f, input, view, once, mode));
  let pick = 0;
  results.forEach((r, i) => {
    const best = results[pick];
    if (best === undefined) return;
    const stricter = SEVERITY[r.decision] > SEVERITY[best.decision];
    const tieWins = SEVERITY[r.decision] === SEVERITY[best.decision] && best.grantId === undefined && best.approvalId === undefined
      && (r.grantId !== undefined || r.approvalId !== undefined);
    if (stricter || tieWins) pick = i;
  });
  const chosen = results[pick] ?? { decision: 'allow', rule: 'allow.base' };
  const action = found[pick]?.action ?? { category: 'unknown', target: { kind: 'none' }, recognizedBy: 'none', evidence: [] };
  const asked = found.filter((_, i) => results[i]?.decision === 'ask');
  const verdict: PolicyVerdict = {
    decision: chosen.decision, rule: chosen.rule, category: action.category, actions: found.map((f) => f.action), mode,
    agentText: agentText(chosen.decision, chosen.rule),
  };
  if (chosen.grantId !== undefined) verdict.grantId = chosen.grantId;
  if (chosen.approvalId !== undefined) verdict.approvalId = chosen.approvalId;
  if (chosen.decision === 'ask' || chosen.decision === 'handover') verdict.ask = askFor(asked, chosen.decision === 'handover', at);
  return verdict;
}
