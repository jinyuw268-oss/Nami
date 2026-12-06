// 请求里系统写的几项（05 第 8.1 节）：分组键、后果文案和能否撤销（按类别）、“做什么”的一句话
// “事实”栏只放核实过的值。
import { FACT_KIND_LABELS, type ActionCategory, type ActionTarget, type ApprovalRequest, type ClassifiedAction, type Recognition } from '@product/protocol';
import { parseUrl } from './classify/surface.js';
import { normalizeHost } from './site.js';

type Reversible = ApprovalRequest['consequence']['reversible'];

/** 能否撤销按类别给；不在表里的为 unknown（界面写“不确定”）。 */
const REVERSIBLE: Partial<Readonly<Record<ActionCategory, Reversible>>> = {
  mcp_connect: 'yes', self_permission: 'yes',
  fs_delete: 'partly', program_install: 'partly', download: 'partly', download_program: 'partly',
  fs_outside: 'no', discard_changes: 'no', auto_exec_config: 'no', sandbox_escape: 'no', net_direct: 'no', secrets: 'no', system_config: 'no',
  credential_entry: 'no', send: 'no', publish: 'no', submit: 'no', catastrophic: 'no', payment: 'no',
};
/** 多项取最差的。 */
const WORST: readonly Reversible[] = ['no', 'unknown', 'partly', 'yes'];

/** 后果文案按类别固定（8.1 的举例）；没写的类别用规则说明。 */
const CONSEQUENCE: Partial<Readonly<Record<ActionCategory, string>>> = {
  fs_outside: '会在工作文件夹外新建或改动这个文件；本产品不做文件回滚',
  fs_delete: '会删除文件；10 MB 以内的文件删除前已备份进记录',
  discard_changes: '未提交的改动会丢失',
  program_install: '会下载并运行别人的代码，代码在沙箱里运行',
  send: '会对外发出，对方会收到', publish: '会对外发出，对方会收到', submit: '会对外发出，对方会收到',
  mcp_connect: '会运行这个程序或连接这个地址',
};
const OUTSIDE_SANDBOX = '批准后这条命令整条在沙箱外运行一次，能读写你能读写的地方、直接联网，不经网站清单';

function objectOf(target: ActionTarget): string {
  switch (target.kind) {
    case 'path': return target.path;
    case 'site': return target.port === 80 || target.port === 443 ? target.host : `${target.host}:${target.port}`;
    case 'command': return target.key.join(' ');
    case 'app': return target.app.id;
    case 'mcp': return target.tool === undefined ? target.serverId : `${target.serverId}/${target.tool}`;
    case 'outward': return target.to;
    case 'none': return '-';
  }
}

/** 根任务 + 类别 + 对象，一个空格连接；只由这三项算出，同一根任务里稳定。 */
export const groupKey = (root: string, category: ActionCategory, target: ActionTarget): string => [root, category, objectOf(target)].join(' ');

export function consequenceFor(kind: ApprovalRequest['kind'], categories: readonly ActionCategory[], fallback = ''): ApprovalRequest['consequence'] {
  const reversible = WORST.find((r) => categories.some((c) => (REVERSIBLE[c] ?? 'unknown') === r)) ?? 'unknown';
  if (kind === 'sandbox_denied') return { text: OUTSIDE_SANDBOX, reversible: 'no' };
  const text = categories.map((c) => CONSEQUENCE[c]).find((t) => t !== undefined) ?? fallback;
  return { text, reversible };
}

const PATH_VERBS: Readonly<Record<Extract<ActionTarget, { kind: 'path' }>['op'], string>> = { read: '读取', write: '写入', delete: '删除', move: '移动' };
const OUTWARD_VERBS: Partial<Readonly<Record<ActionCategory, string>>> = { send: '发送到', publish: '发布到', submit: '提交到', payment: '付款到' };
const APP_VERBS: Partial<Readonly<Record<ActionCategory, string>>> = { desktop_observe: '查看', app_automation: '用命令驱动' };
const COMMAND_SHOWN = 120;

/** 命令原文进标题：空白（换行、制表符）并成一个空格；超过 120 个字符截断并写明总长，完整命令在 facts 里。 */
function commandText(text: string): string {
  const chars = [...text.replace(/\s+/g, ' ')];
  return chars.length <= COMMAND_SHOWN ? chars.join('') : `${chars.slice(0, COMMAND_SHOWN).join('')}…（命令共 ${[...text].length} 个字符，完整命令见下方）`;
}

function hostOf(url: string): string {
  return normalizeHost(parseUrl(url)?.hostname ?? '');
}

function siteText(target: Extract<ActionTarget, { kind: 'site' }>, urls: readonly string[]): string {
  const full = urls.find((url) => hostOf(url) === target.host);
  if (full !== undefined) return full;
  const standard = (target.scheme === 'https' && target.port === 443) || (target.scheme === 'http' && target.port === 80);
  return `${target.scheme}://${target.host}${standard ? '' : `:${target.port}`}`;
}

/**
 * action.facts（05 第 8.1 节 facts 的注释）：label 是事实的种类（labels.ts），value 只取核实过的值。
 * 不取证据字符串，也不取页面、软件上的文字（那些留在 items.evidence，给依据面板）。
 * 文件大小、预算这两类要有量出来的数字才写；现在调用事实里没有大小，预算数字等推算里的 BudgetState（budget.ts）。
*/
export function verifiedFacts(
  actions: readonly ClassifiedAction[], urls: readonly string[], observedUrls: readonly string[], denyReadEntry: string | undefined,
): ApprovalRequest['action']['facts'] {
  const known = [...urls, ...observedUrls];
  const out: ApprovalRequest['action']['facts'] = [];
  const seen = new Set<string>();
  const push = (label: string, value: string, recognizedBy: Recognition): void => {
    if (value === '') return;
    const key = `${label}\0${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label, value, recognizedBy });
  };
  for (const action of actions) {
    const { target, recognizedBy } = action;
    switch (target.kind) {
      case 'path':
        push(FACT_KIND_LABELS.path, target.path, recognizedBy);
        break;
      case 'command':
        push(FACT_KIND_LABELS.command, target.text, recognizedBy);
        break;
      case 'site':
        push(FACT_KIND_LABELS.url, siteText(target, known), recognizedBy);
        break;
      case 'app':
        push(FACT_KIND_LABELS.app, target.app.name === '' ? target.app.id : target.app.name, recognizedBy);
        break;
      case 'outward': {
        const url = known.find((item) => hostOf(item) === target.to);
        if (url !== undefined) push(FACT_KIND_LABELS.url, url, recognizedBy);
        break;
      }
      default:
        break;
    }
  }
  if (denyReadEntry !== undefined) push(FACT_KIND_LABELS.deny_read, denyReadEntry, 'fact');
  return out;
}

/**
 * action.summary（05 第 8.1 节“做什么怎么写”）：决定结果的那个动作写成“动作 对象”，不带冒号、不写类别名。
 * 只用系统认出的目标（路径、命令原文、网址、软件身份、主机），不取证据字符串：证据里可能有页面、软件上的文字。
*/
export function actionSummary(category: ActionCategory, target: ActionTarget, tool: string | undefined, urls: readonly string[]): string {
  switch (target.kind) {
    case 'path': return `${PATH_VERBS[target.op]} ${target.path}`;
    case 'command': return `运行 ${commandText(target.text)}`;
    case 'site': return `访问 ${siteText(target, urls)}`;
    case 'app': return `${APP_VERBS[category] ?? '操作'} ${target.app.name === '' ? target.app.id : target.app.name}`;
    case 'mcp': return category === 'mcp_connect' || target.tool === undefined ? `连接 ${target.serverId}` : `调用 ${target.serverId} 的 ${target.tool}`;
    case 'outward': return `${OUTWARD_VERBS[category] ?? '发到'} ${target.to}`;
    case 'none': return `调用工具 ${tool ?? '-'}`;
  }
}
