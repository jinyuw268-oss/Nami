// Several of the requested system (05 Section 8.1): Group keys, text of consequences and possible revocation (by category), the phrase "do what"
// The "fact" column only shows verified values.
import { FACT_KIND_LABELS, type ActionCategory, type ActionTarget, type ApprovalRequest, type ClassifiedAction, type Recognition } from '@product/protocol';
import { parseUrl } from './classify/surface.js';
import { normalizeHost } from './site.js';

type Reversible = ApprovalRequest['consequence']['reversible'];

/** Can you withdraw the category; not included in the table unknown (Interface writing "uncertainty" )*/
const REVERSIBLE: Partial<Readonly<Record<ActionCategory, Reversible>>> = {
  mcp_connect: 'yes', self_permission: 'yes',
  fs_delete: 'partly', program_install: 'partly', download: 'partly', download_program: 'partly',
  fs_outside: 'no', discard_changes: 'no', auto_exec_config: 'no', sandbox_escape: 'no', net_direct: 'no', secrets: 'no', system_config: 'no',
  credential_entry: 'no', send: 'no', publish: 'no', submit: 'no', catastrophic: 'no', payment: 'no',
};
/** The worst of many.*/
const WORST: readonly Reversible[] = ['no', 'unknown', 'partly', 'yes'];

/** The consequences are fixed by category (8.1 examples); unwritten categories are described by rules.*/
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

/** Root task + Category + Object, a space connected; only three are calculated, stable in the same task.*/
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

/** Command as it is: blank (line break, tab) and in a space; more than 120 characters cut and the total length is in facts Lee.*/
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
 * action.facts (05 Section 8.1 facts and the following remarks: label It's the kind of fact (labels.ts), value Only verified values.
 * No evidence string, no page, text on software (those left)items.evidence To the panel.
 * Document size, budget sizes, and numbers; no size in the call, budget figures, etc.BudgetState (budget.ts).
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
 * action.summary Section 8.1 "Do what you want": "Action object," no colon, no class name.
 * Targets recognized by the system only (paths, commands, originals, web sites, software identities, hosts), not taking evidence strings: there may be pages in the evidence, text on the software.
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
