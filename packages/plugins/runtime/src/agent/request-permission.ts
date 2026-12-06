// request_permission（04 第 6.1、6.2 节；05 第 7.3 节）：Agent 申请扩大自己的权限。
// 类别 self_permission、不算只读；facts.permission 原样放 change；管线第 3 步一定先问
// 批准前权限不变，批准后由 05 建本次任务内授权；本工具 execute 只在获批后回报模型。答疑委派不提供。
import type { JsonSchemaObject, Tool, ToolProvider, ToolsetContext } from '@product/contracts';
import { object, permissionChange, string, type PermissionChange, type Schema } from '@product/protocol';

const REASON = string({ minLength: 1 });
const ARGS: Schema<{ change: PermissionChange; reason: string }> = object({ change: permissionChange, reason: REASON });

const CHANGE_SCHEMA: JsonSchemaObject = {
  type: 'object',
  description: '申请内容：网站、路径、桌面软件、命令或外部工具之一',
  properties: {
    kind: { type: 'string', enum: ['site', 'path', 'desktop_app', 'command', 'mcp_tool'] },
    host: { type: 'string' }, subdomains: { type: 'boolean' }, port: { type: 'integer' },
    path: { type: 'string' }, access: { type: 'string', enum: ['read', 'write', 'delete'] },
    app: { type: 'string' }, command: { type: 'string' },
    serverId: { type: 'string' }, tool: { type: 'string' },
  },
  required: ['kind'],
};

function summarize(change: PermissionChange): string {
  switch (change.kind) {
    case 'site': return `申请访问网站 ${change.host}`;
    case 'path': return `申请${change.access === 'read' ? '读' : change.access === 'delete' ? '删' : '写'}路径 ${change.path}`;
    case 'desktop_app': return `申请操作 ${change.app}`;
    case 'command': return `申请命令 ${change.command}`;
    case 'mcp_tool': return `申请外部工具 ${change.tool}`;
  }
}

function requestPermissionTool(): Tool<{ change: PermissionChange; reason: string }> {
  return {
    name: 'request_permission',
    title: '申请权限',
    description: '申请扩大自己的权限（网站、路径、桌面软件、命令或外部工具）。用户批准前权限不变；只能批到本次任务内。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['change', 'reason'],
      properties: {
        change: CHANGE_SCHEMA,
        reason: { type: 'string', description: '为什么需要这项权限' },
      },
    },
    category: 'self_permission',
    readOnly: false,
    interrupt: 'finish',
    timeoutMs: 10_000,
    validate(args) {
      const checked = ARGS.check(args);
      if (!checked.ok) return { error: checked.issues.map((i) => `${i.path === '' ? '参数' : i.path}：${i.message}`).join('；') };
      return checked.value;
    },
    facts(args) {
      const summary = summarize(args.change);
      return { tool: 'request_permission', category: 'self_permission', readOnly: false, permission: args.change, summary };
    },
    summarize: (args) => summarize(args.change),
    async execute(args) {
      return {
        ok: true,
        content: [{ kind: 'text', text: `用户已批准：本次任务内${summarize(args.change).replace(/^申请/, '')}。下次真正做这件事时会按新授权判定。` }],
        effectsComplete: true,
      };
    },
  };
}

/** 工具提供者 permission（04 第 5.1、6.1 节）：答疑委派不提供。 */
export function requestPermissionProvider(): ToolProvider {
  const tool = requestPermissionTool();
  return {
    id: 'permission',
    toolsFor: (ctx: ToolsetContext): Tool[] => (ctx.assignment.purpose === 'consult' ? [] : [tool]),
  };
}
