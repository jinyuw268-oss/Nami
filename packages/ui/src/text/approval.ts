// 审批卡片上系统写的固定文字（07 第 8.2 节）：范围、对象的覆盖面、目标、能否撤销。
// 规则、类别、识别方式的中文名取 protocol 的名称表（05 第 3.3 节），这里不自己起名。
import type { ActionTarget, GrantMatcher, GrantScope, Recognition } from '@product/protocol';
import { punycodeOf } from './chars.js';

/** “本次任务内”一律对整个团队，没有“只对这个 Agent”。 */
export const SCOPE_TEXT: Readonly<Record<GrantScope, string>> = Object.freeze({ once: '只这一次', task: '本次任务内（全队）', always: '以后都' });

const OPS: Readonly<Record<'read' | 'write' | 'delete', string>> = { read: '读', write: '写', delete: '删' };
const OUTWARD: Readonly<Record<'send' | 'publish' | 'submit', string>> = { send: '发送到', publish: '发布到', submit: '提交到' };

export function describeMatcher(matcher: GrantMatcher): string {
  switch (matcher.kind) {
    case 'site': {
      const { host, subdomains, ports } = matcher.rule;
      const ascii = punycodeOf(host);
      const name = ascii === undefined ? host : `${host}（${ascii}）`;
      if (subdomains) return `${name} 及其所有子域名`;
      return ports === undefined || ports.length === 0 ? `这一个主机：${name}` : `这一个主机：${name}（端口 ${ports.join('、')}）`;
    }
    case 'any_site': return '浏览器访问任何网站';
    case 'path': {
      const ops = matcher.ops.map((op) => OPS[op]).join('、');
      return `${matcher.root}${matcher.subtree ? ' 及其下所有内容' : ''}（${ops}）`;
    }
    case 'command': return `命令：${matcher.key.join(' ')}`;
    case 'app': return `软件：${matcher.app.name}`;
    case 'mcp': return `MCP 服务器 ${matcher.serverId}${matcher.tool === undefined ? '' : ` 的 ${matcher.tool}`}`;
    case 'plugin_tool': return `插件 ${matcher.providerId} 的工具 ${matcher.tool}`;
    case 'outward': return `在${matcher.channel === 'browser' ? '浏览器' : '桌面软件'}里${OUTWARD[matcher.category]} ${matcher.to}`;
  }
}

export function describeTarget(target: ActionTarget): string {
  switch (target.kind) {
    case 'command': return target.text;
    case 'path': return `${{ read: '读取', write: '写入', delete: '删除', move: '移动' }[target.op]} ${target.path}`;
    case 'site': return `${target.scheme}://${target.host}:${target.port}`;
    case 'app': return `软件：${target.app.name}`;
    case 'mcp': return `MCP 服务器 ${target.serverId}${target.tool === undefined ? '' : ` 的 ${target.tool}`}`;
    case 'outward': return `${OUTWARD_TARGET[target.channel]} ${target.to}`;
    case 'none': return '';
  }
}
const OUTWARD_TARGET: Readonly<Record<'browser' | 'desktop', string>> = { browser: '在浏览器里对外发出到', desktop: '在桌面软件里对外发出到' };

export function reversibleText(value: 'yes' | 'partly' | 'no' | 'unknown'): string {
  return { yes: '可以撤销', partly: '部分可以撤销', no: '不能撤销', unknown: '能否撤销不清楚' }[value];
}

/** 卡片上的固定文字（07 第 8.2 节），全是系统写的字。 */
export const APPROVAL_TEXTS = Object.freeze({
  requests: '请求：',
  factsTitle: '事实（系统）',
  externalTitle: '网页或软件里的文字（未核实）',
  reasonTitle: 'Agent 说的理由（未核实）',
  none: '—',
  who: '谁：',
  what: '做什么：',
  rule: '规则：',
  recognizedBy: '怎么认出来的：',
  consequence: '后果：',
  scope: '范围：',
  object: '对象：',
  objectDefault: '默认范围',
  objectWider: '更宽',
  note: '附言：',
  approve: '批准',
  deny: '拒绝',
  handoverDone: '我已完成',
  handoverDeclined: '我不做',
  unlimited: '不设上限继续',
  keepPaused: '保持暂停',
  reviewing: '代审中，你仍可直接回答',
  byReviewer: '由代审',
  byGrant: '按已有授权',
  approved: '已批准',
  denied: '已拒绝',
  done: '已完成',
  sandboxRerun: '批准后这条命令会在沙箱外重新运行：这条命令会不受限制地运行一次',
  handoverTitle: '遇到付款，交给你本人完成',
  groupCount: (n: number): string => `${n} 条同类请求`,
  approveAll: '全部批准',
  denyAll: '全部拒绝',
  queueTitle: '等你处理',
  queueCount: (n: number): string => `${n} 项`,
  externalFrom: (from: 'page' | 'app' | 'mcp'): string => `来自${{ page: '网页', app: '软件', mcp: 'MCP 服务器' }[from]}，未核实`,
});

/** 事实栏只留核实过的识别方式。signal、declared 是页面、软件或 Agent 自己的话，none 是认不出，都不进“事实（系统）”。 */
const VERIFIED_RECOGNITION: ReadonlySet<Recognition> = new Set(['boundary', 'fact', 'pattern']);

export function verifiedFacts<T extends { readonly recognizedBy: Recognition }>(facts: readonly T[]): T[] {
  return facts.filter((fact) => VERIFIED_RECOGNITION.has(fact.recognizedBy));
}

/** 规则名和类别名一样时只写一次；不一样才写成“规则（类别）”。 */
export function ruleShown(ruleName: string, categoryName: string): string {
  return ruleName === categoryName ? ruleName : `${ruleName}（${categoryName}）`;
}
