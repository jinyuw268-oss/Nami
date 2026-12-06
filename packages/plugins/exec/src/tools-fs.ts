// Documentation tools for the first tier: fs_read, fs_list, fs_search, fs_write, fs_edit, fs_move, fs_delete, fs_mkdir (06 Section 3.3 )
// Each tool: parameters Schema (check and check for model)JSON Schema) 05, Summary of sentence, Enforcement (after FsCapability.file) and the text of the results.
import { isAbsolute, join } from 'node:path';
import type { DenialRecord, FsOp, FsOpResult, Tool, ToolExecContext, ToolOutcome, ToolResultPart } from '@product/contracts';
import { array, boolean, integer, object, optional, refine, string, type ActionCategory, type Infer, type Schema, type ToolCallFacts } from '@product/protocol';
import type { LocalFs } from './computer.js';
import { MAX_LIST_ITEMS } from './file-read.js';
import { MAX_LISTED_CHANGES } from './file-changes.js';
import { effectsOf, fsContext, jsonSchemaFor, text, validateWith, type ToolDeps } from './tools-common.js';

const path = string({ minLength: 1, maxLength: 4096 });
const sha = string({ pattern: /^[0-9a-f]{64}$/ });
const regex = refine(string({ minLength: 1, maxLength: 2000 }), '要是合法的正则', (value): value is string => {
  try {
    new RegExp(value);
    return true;
  } catch {
    // Expected failure: model giving a normal and non-legal pattern, reported back in the context of the parameters
    return false;
  }
});

type PathAccess = NonNullable<ToolCallFacts['paths']>[number]['access'];

interface FileTool<S extends Schema<unknown>> {
  name: string;
  title: string;
  description: string;
  docs: Record<string, string>;
  schema: S;
  category: ActionCategory;
  readOnly: boolean;
  destructive?: boolean;
  paths(args: Infer<S>): { path: string; access: PathAccess }[];
  toOp(args: Infer<S>): FsOp;
  summarize(args: Infer<S>): string;
  /** The contents of the model when it succeeds.*/
  render(result: Extract<FsOpResult, { ok: true }>, args: Infer<S>, ctx: ToolExecContext): Promise<ToolResultPart[]> | ToolResultPart[];
}

/** Time to modify UTC"Year-month-day: Minutes: sec" (no global tool)Date, CR-08). */
const MODIFIED_TIME = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' });

// No, "Ask your permission to run again": the tool is not sure if the approval was actually built, and the stoppage rerun is done by the pipe.
const DENIED_HINT = '系统沙箱拦下了这次访问。';
/** Time frame for file tool: line-based timing, same value given to file work process, to be invalidated at point.*/
const FILE_TOOL_TIMEOUT_MS = 30_000;
const ATTACHMENT_READONLY = '附件目录只读，要改请先复制到工作文件夹';

function lexical(given: string): string {
  const rooted = given.startsWith('/');
  const out: string[] = [];
  for (const part of given.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `${rooted ? '/' : ''}${out.join('/')}`;
}

function inAttachmentTree(given: string): boolean {
  const parts = lexical(given).split('/');
  return parts.some((part, index) => part === 'product-scratch' && parts[index + 2] === 'attachments');
}

function defineFileTool<S extends Schema<unknown>>(deps: ToolDeps, fs: LocalFs, spec: FileTool<S>): Tool<Infer<S>> {
  const absolute = (workspace: string, given: string): string => (isAbsolute(given) ? given : join(workspace, given));
  return {
    name: spec.name, title: spec.title, description: spec.description, inputSchema: jsonSchemaFor(spec.schema, spec.docs),
    category: spec.category, layer: 'fs', readOnly: spec.readOnly, interrupt: 'finish', timeoutMs: FILE_TOOL_TIMEOUT_MS,
    validate: (raw) => {
      const parsed = validateWith(spec.schema as Schema<Infer<S>>)(raw);
      if (typeof parsed !== 'object' || parsed === null || 'error' in parsed) return parsed;
      if (!spec.readOnly && spec.paths(parsed).some((entry) => inAttachmentTree(entry.path))) return { error: ATTACHMENT_READONLY };
      return parsed;
    },
    facts: (args, factsContext) => ({
      tool: spec.name, category: spec.category, layer: 'fs', readOnly: spec.readOnly,
      paths: spec.paths(args).map((entry) => ({ path: absolute(factsContext.workspace, entry.path), access: entry.access })),
      ...(spec.destructive === true ? { destructive: true } : {}),
      summary: spec.summarize(args),
    }),
    summarize: spec.summarize,
    boundary: async (ctx) => (await deps.boundaryFor(ctx)).sandbox,
    execute: async (args, ctx): Promise<ToolOutcome> => {
      const hitsAttachment = !spec.readOnly && spec.paths(args).some((entry) => inAttachmentTree(entry.path) || inAttachmentTree(absolute(ctx.workspace, entry.path)));
      if (hitsAttachment) return { ok: false, content: [text(ATTACHMENT_READONLY)], effectsComplete: true, error: { kind: 'io_error', message: ATTACHMENT_READONLY } };
      const result = await fs.file(spec.toOp(args), { ...fsContext(ctx, await deps.boundaryFor(ctx)), signal: ctx.signal, timeoutMs: FILE_TOOL_TIMEOUT_MS });
      if (!result.ok) {
        if (result.error !== 'denied_by_sandbox') return { ok: false, content: [text(result.message)], effectsComplete: true, error: { kind: result.error, message: result.message } };
        const record: DenialRecord = { op: spec.readOnly ? 'read' : 'write', target: result.path ?? '', via: 'os_log', at: deps.clock.now() };
        const sandboxDenied = await deps.reportDenials(ctx, [record]);
        return { ok: false, content: [text(`${result.message}\n${DENIED_HINT}`)], effectsComplete: true, error: { kind: result.error, message: result.message }, sandboxDenied };
      }
      const complete = spec.name !== 'fs_delete' || ((result.data as { files?: number }).files ?? 0) <= MAX_LISTED_CHANGES;
      return { ok: true, content: await spec.render(result, args, ctx), effects: effectsOf(result), effectsComplete: complete };
    },
  };
}

const readSchema = object({ path, offset: optional(integer({ min: 1 })), limit: optional(integer({ min: 1, max: 10_000 })) });
const listSchema = object({ path: optional(path), depth: optional(integer({ min: 1, max: 20 })), glob: optional(string({ minLength: 1 })) });
const searchSchema = object({ pattern: regex, path: optional(path), glob: optional(string({ minLength: 1 })), maxResults: optional(integer({ min: 1, max: 1000 })) });
const writeSchema = object({ path, content: string(), expectedHash: optional(sha) });
const editSchema = object({
  path, edits: array(object({ old: string({ minLength: 1 }), new: string(), replaceAll: optional(boolean()) }), { minLength: 1, maxLength: 100 }), expectedHash: optional(sha),
});
const moveSchema = object({ from: path, to: path, overwrite: optional(boolean()) });
const deleteSchema = object({ path, recursive: optional(boolean()) });
const mkdirSchema = object({ path });

const first = (result: Extract<FsOpResult, { ok: true }>, fallback: string): string => result.effects?.created[0] ?? result.effects?.modified[0] ?? fallback;

export function fileTools(deps: ToolDeps, fs: LocalFs, options: { images: boolean }): Tool[] {
  const tools = [
    defineFileTool(deps, fs, {
      name: 'fs_read', title: '读取文件', category: 'fs_read', readOnly: true, schema: readSchema,
      description: '读文本文件，带行号返回；offset 是起始行（从 1 起），limit 是行数。图片会作为图片给你看（模型能看图时）；二进制文件只告诉大小。',
      docs: { path: '文件路径，相对工作文件夹或绝对路径', offset: '起始行，从 1 起，默认 1', limit: '最多读几行，默认 2000' },
      paths: (args) => [{ path: args.path, access: 'read' }],
      toOp: (args) => ({ op: 'read', ...args }),
      summarize: (args) => `读取文件：${args.path}`,
      render: async (result, _args, ctx) => {
        const data = result.data as { kind: string; text?: string; startLine?: number; endLine?: number; totalLines?: number; truncated?: boolean; sha256?: string; mime?: string; size?: number; base64?: string };
        if (data.kind === 'image') {
          if (!options.images || data.base64 === undefined || data.mime === undefined) return [text(`图片文件：${data.mime ?? '未知类型'}，${data.size ?? 0} 字节（当前模型看不了图片）`)];
          return [{ kind: 'image', blob: await ctx.blobs.put(Buffer.from(data.base64, 'base64'), data.mime) }];
        }
        const more = data.truncated === true ? '；后面还有，用 offset 接着读' : '';
        return [text(`${data.text ?? ''}\n（第 ${data.startLine}–${data.endLine} 行，共 ${data.totalLines} 行${more}；sha256 ${data.sha256 ?? ''}）`)];
      },
    }),
    defineFileTool(deps, fs, {
      name: 'fs_list', title: '列目录', category: 'fs_read', readOnly: true, schema: listSchema,
      description: `列出目录里的内容：名称、种类、大小、修改时间（UTC）；depth 是往下几层（默认 1），glob 过滤；最多 ${MAX_LIST_ITEMS} 项。`,
      docs: { path: '目录路径，默认工作文件夹', depth: '往下几层，默认 1', glob: '路径通配，如 *.ts、src/**/*.md' },
      paths: (args) => [{ path: args.path ?? '.', access: 'read' }],
      toOp: (args) => ({ op: 'list', path: args.path ?? '.', ...(args.depth === undefined ? {} : { depth: args.depth }), ...(args.glob === undefined ? {} : { glob: args.glob }) }),
      summarize: (args) => `列目录：${args.path ?? '.'}`,
      render: (result) => {
        const data = result.data as { entries: { path: string; kind: string; size: number; mtimeMs: number }[]; truncated: boolean };
        const lines = data.entries.map((entry) => `${entry.kind.padEnd(7)} ${String(entry.size).padStart(10)}  ${MODIFIED_TIME.format(entry.mtimeMs)}  ${entry.path}`);
        return [text(`${lines.join('\n')}${data.truncated ? `\n（只列出前 ${MAX_LIST_ITEMS} 项）` : ''}` || '（空目录）')];
      },
    }),
    defineFileTool(deps, fs, {
      name: 'fs_search', title: '搜索文本', category: 'fs_read', readOnly: true, schema: searchSchema,
      description: '按正则在文本文件里搜索，返回路径、行号和那一行；跳过二进制文件和 .git、node_modules。',
      docs: { pattern: '正则表达式', path: '搜索的目录或文件，默认工作文件夹', glob: '只搜匹配的文件，如 *.ts', maxResults: '最多返回几条，默认 100，最多 1000' },
      paths: (args) => [{ path: args.path ?? '.', access: 'read' }],
      toOp: (args) => ({ op: 'search', pattern: args.pattern, ...(args.path === undefined ? {} : { path: args.path }), ...(args.glob === undefined ? {} : { glob: args.glob }), ...(args.maxResults === undefined ? {} : { maxResults: args.maxResults }) }),
      summarize: (args) => `搜索：${args.pattern}`,
      render: (result) => {
        const data = result.data as { results: { path: string; line: number; text: string }[]; truncated: boolean };
        const lines = data.results.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`);
        return [text(`${lines.join('\n') || '没有匹配'}${data.truncated ? '\n（结果被截断，缩小范围或调大 maxResults）' : ''}`)];
      },
    }),
    defineFileTool(deps, fs, {
      name: 'fs_write', title: '写入文件', category: 'fs_write', readOnly: false, schema: writeSchema,
      description: '新建文件或整个覆盖；父目录不存在会一并建。要改文件里的一小段请用 fs_edit。expectedHash 给了就先核对文件当前的 sha256，对不上报 conflict。',
      docs: { path: '文件路径', content: '完整的新内容', expectedHash: '读到这个文件时的 sha256，防止覆盖别人刚改的内容' },
      paths: (args) => [{ path: args.path, access: 'write' }],
      toOp: (args) => ({ op: 'write', ...args }),
      summarize: (args) => `写入文件：${args.path}`,
      render: (result, args) => {
        const data = result.data as { bytes: number; sha256: string; created: boolean };
        return [text(`已${data.created ? '新建' : '覆盖'} ${first(result, args.path)}（${data.bytes} 字节，sha256 ${data.sha256}）`)];
      },
    }),
    defineFileTool(deps, fs, {
      name: 'fs_edit', title: '修改文件', category: 'fs_write', readOnly: false, schema: editSchema,
      description: '按原文替换：edits 里每项的 old 必须在文件里恰好出现一次（要全换写 replaceAll）；找不到或不唯一就报错，文件不动。',
      docs: { path: '文件路径', edits: '替换列表，按顺序做，全部成功才写入', expectedHash: '读到这个文件时的 sha256' },
      paths: (args) => [{ path: args.path, access: 'write' }],
      toOp: (args) => ({ op: 'edit', ...args }),
      summarize: (args) => `修改文件：${args.path}`,
      render: (result, args) => {
        const data = result.data as { sha256: string; replacements: number };
        return [text(`已在 ${first(result, args.path)} 替换 ${data.replacements} 处；新的 sha256 ${data.sha256}`)];
      },
    }),
    defineFileTool(deps, fs, {
      name: 'fs_move', title: '移动文件', category: 'fs_write', readOnly: false, schema: moveSchema,
      description: '移动或改名文件、目录；目标已存在要写 overwrite（目录不能被覆盖）。',
      docs: { from: '原路径', to: '新路径', overwrite: '目标是已有文件时允许覆盖' },
      paths: (args) => [{ path: args.from, access: 'move_from' }, { path: args.to, access: 'move_to' }],
      toOp: (args) => ({ op: 'move', ...args }),
      summarize: (args) => `移动：${args.from} → ${args.to}`,
      render: (_result, args) => [text(`已移动 ${args.from} → ${args.to}`)],
    }),
    defineFileTool(deps, fs, {
      name: 'fs_delete', title: '删除文件', category: 'fs_delete', readOnly: false, destructive: true, schema: deleteSchema,
      description: '删除文件或目录；非空目录要写 recursive。删除前会把 10 MB 以内、合计 100 MB 以内的文件备份，结果里列出备份的引用。',
      docs: { path: '要删除的路径', recursive: '连目录里的内容一起删' },
      paths: (args) => [{ path: args.path, access: 'delete' }],
      toOp: (args) => ({ op: 'delete', ...args }),
      summarize: (args) => `删除：${args.path}`,
      render: (result, args) => {
        const data = result.data as { files: number; bytes: number; backedUp: number; notBackedUp: number };
        const note = data.notBackedUp > 0 ? `，${data.notBackedUp} 个太大没有备份` : '';
        const refs: ToolResultPart[] = (result.effects?.backups ?? []).slice(0, 50).map((blob) => ({ kind: 'ref', blob, note: '已删除文件的备份' }));
        return [text(`已删除 ${args.path}：${data.files} 个文件，${data.bytes} 字节；备份 ${data.backedUp} 个${note}`), ...refs];
      },
    }),
    defineFileTool(deps, fs, {
      name: 'fs_mkdir', title: '新建目录', category: 'fs_write', readOnly: false, schema: mkdirSchema,
      description: '新建目录，父目录不存在一并建；已经有这个目录不算错。',
      docs: { path: '目录路径' },
      paths: (args) => [{ path: args.path, access: 'write' }],
      toOp: (args) => ({ op: 'mkdir', ...args }),
      summarize: (args) => `新建目录：${args.path}`,
      render: (result, args) => [text((result.data as { created: boolean }).created ? `已新建目录 ${args.path}` : `目录已存在：${args.path}`)],
    }),
  ];
  return tools;
}
