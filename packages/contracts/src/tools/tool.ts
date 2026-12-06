// 工具、工具提供者与登记处（04 第 5.1 节）：扩展点“工具”（00 第 4.2 节、02 第 5.1 节的 tool）。
// 工具把事实交给 05 判定，自己不决定问不问（04 第 5.2 节）；第一至三层的工具由 06 用这里的接口实现（00 第 9.3 节第 4 条）。
import type {
  AgentId, AssignmentId, BlobRef, ComputerSessionId, DeclaredEffect, EpochMs, FileEffect, Layer, LeaseId, PluginId, ReapedLeftovers, Seq, TaskId,
  ToolCallFacts, ToolCallId, ToolErrorCode, ActionCategory, ModelCapabilities, WaitTarget,
} from '@product/protocol';
import type { BlobStore } from '../journal/index.js';
import type { JsonSchemaObject } from '../models/index.js';
import type { CollabPort } from '../orchestrator/index.js';
import type { AgentSpec } from '../runtime/index.js';

export interface Tool<A = unknown> {
  /** 在一次委派的工具集里唯一；只用 ^[a-z][a-z0-9_]{0,63}$（03 第 2.1 节第 4 条）。 */
  name: string;
  /** 中文显示名，如“运行命令”。 */
  title: string;
  /** 给模型看的说明。 */
  description: string;
  /** 参数的 JSON Schema，由 03 转成各写法的工具定义。04 写作 JsonSchema，暂定取 03 ModelToolDef.inputSchema 的同一类型。 */
  inputSchema: JsonSchemaObject;
  /** 取值归 05。 */
  category: ActionCategory;
  /** 协作、记忆、技能等工具没有。 */
  layer?: Layer;
  /** 不改变本产品之外的任何东西。 */
  readOnly: boolean;
  /** 打转的 repeat 阈值对它加倍（04 第 4.7 节）。 */
  pollable?: boolean;
  /** 收到打断信号时当场停（abort）还是做完这一步再停（finish）（04 第 5.5 节）。 */
  interrupt: 'abort' | 'finish';
  timeoutMs: number;
  /**
   * 暂定：按参数定的超时，给了就以它为准（06 第 3.3 节：cmd_run 取 timeoutSec 加 10 秒）；04 第 5.1 节只有固定的 timeoutMs。
   * 派发前复核挂起等批准的那段不算（04 第 5.5 节，见 ToolExecContext.holdTimeout）。
   */
  timeoutFor?(args: A): number;
  /** 执行前要有电脑会话或桌面租约（06）。 */
  needsComputer?: 'browser' | 'desktop';
  /** JSON Schema 之外的检查，例如路径格式。 */
  validate(args: unknown): A | { error: string };
  /** 交给 05 的事实（04 第 5.2 节）。 */
  facts(args: A, ctx: ToolFactsContext): ToolCallFacts;
  /** 暂定：模型在参数里声明的效果（06 第 5.6、6.5 节的 effect），管线第 2 步原样交给 05 的 PolicyInput.declaredEffect；没有这个参数的工具不实现。 */
  declaredEffect?(args: A): DeclaredEffect | undefined;
  /** 由代码生成的一句话，如“运行命令：npm test”，不让模型写。 */
  summarize(args: A): string;
  execute(args: A, ctx: ToolExecContext): Promise<ToolOutcome>;
  /** 这次运行进不进系统沙箱（06 第 4.2 节 ExecBoundary.sandbox，值来自 05 boundaryFor）；只有经执行环境起进程的工具实现，管线第 4 步取，写进 tool.call_started.sandbox。 */
  boundary?(ctx: ToolExecContext): Promise<'enforce' | 'none'>;
  /**
   * 暂定：管线第 4 步（04 第 5.3 节）取电脑会话：needsComputer 的工具由 06 实现，打开或复用这个 Agent 的专用浏览器、申请桌面租约（排队可能很久）。
   * 被 signal 打断时 06 以 cancelled 释放租约并返回 cancelled，管线写 tool.call_rejected；打不开返回 unavailable，管线写 computer_unavailable。
   */
  acquireComputer?(ctx: ComputerAcquireContext): Promise<
    { computerSessionId: ComputerSessionId; epoch: number; leaseId?: LeaseId } | { unavailable: string } | { cancelled: true }
  >;
}

export interface ComputerAcquireContext { agentId: AgentId; rootTaskId: TaskId; assignmentId: AssignmentId; toolCallId: ToolCallId; signal: AbortSignal }

/** 扩展点“工具”（00 第 4.2 节）。第三方插件的可远程形式是 list、prepare、invoke（04 第 1.4 节）。 */
export interface ToolProvider {
  /** 'collab'、'context'、'memory'、'skills'、'fs'、'browser'、'desktop'、'mcp:<serverId>'；第三方插件的为 '<插件标识>/<贡献标识>'（02 第 5.5 节第 3 条）。 */
  id: string;
  toolsFor(ctx: ToolsetContext): Tool[] | Promise<Tool[]>;
}

export interface ToolsetContext {
  agent: AgentSpec;
  assignment: { assignmentId: AssignmentId; purpose: 'plan' | 'work' | 'consult'; role: 'lead' | 'member' | 'solo' };
  /** 已按 04 第 2.4 节取过交集。 */
  layers: Layer[];
  /** 工作文件夹的绝对路径。 */
  workspace: string;
  /** 03 第 7.1 节。 */
  model: ModelCapabilities;
}

export interface ToolRegistry {
  /** 内核装配时调用。 */
  register(provider: ToolProvider): void;
  /** 这个插件最近一次列出的工具（登记处记在内存里，不从执行记录推算）；08 的 plugin.tools 调它。阶段 8。 */
  thirdPartyTools(pluginId: PluginId): ThirdPartyToolInfo[];
  /** 合并各提供者；重名时拒绝后登记的那个并报错，不静默覆盖；第三方之间的重名按（提供者标识，原名）的字典序加序号（04 第 5.1 节）。 */
  toolsetFor(ctx: ToolsetContext): Promise<Tool[]>;
}

/** 某个插件最近一次列出的工具（04 第 5.1 节，阶段 8）。 */
export interface ThirdPartyToolInfo {
  /** '<插件标识>/<贡献标识>'。 */
  providerId: string;
  /** 对外名 ext__<插件段>__<工具段>。 */
  exposedAs: string;
  /** 原名。 */
  name: string;
  /** 截到 2 KB 之后的描述，即给模型看的那份；按外部内容显示。 */
  description: string;
  /** 插件自报的 readOnly，只当建议；算不算只读看 05 的 readOnlyPluginTools。 */
  readOnlyClaimed: boolean;
}

export interface ToolFactsContext { agentId: AgentId; rootTaskId: TaskId; workspace: string }

export interface ToolExecContext {
  agentId: AgentId;
  assignmentId: AssignmentId;
  toolCallId: ToolCallId;
  rootTaskId: TaskId;
  /** 当前方案项声明的层（已按 04 第 2.4 节取过交集）。 */
  layers: Layer[];
  workspace: string;
  /** 停止、超时、接管时触发。 */
  signal: AbortSignal;
  computerSessionId?: ComputerSessionId;
  /** 电脑会话的动作纪元（06 第 7 节），写 tool.call_started 时取。 */
  epoch?: number;
  /** 运行时把这些输出块合并成 tool.output_delta 写入。 */
  emitOutput(stream: 'stdout' | 'stderr', text: string): void;
  /** 01。 */
  blobs: BlobStore;
  /** 只有协作工具拿得到（04b 第 14 节）。 */
  collab?: CollabPort;
  /**
   * 暂定：派发前复核挂起、等你批准（awaiting_dispatch_approval）时由 06 调，管线停表；返回的函数在回到执行时调，接着算剩余的时间（04 第 5.5 节）。
   */
  holdTimeout?(): () => void;
}

/** 工具执行后交回管线的结果，含回填内容和文件改动（04 第 5.1 节）。 */
/** reaped、leftovers：只有经执行环境运行命令的工具填，原样取自 06 这次运行的结果，管线写进 tool.call_finished、tool.call_failed（04 第 5.7 节）。 */
export interface ToolOutcome extends ReapedLeftovers {
  ok: boolean;
  /** 回填给模型的内容（04 第 5.4 节）。 */
  content: ToolResultPart[];
  /** 观察到的文件改动；判断“产出是不是本次写的”靠它（04b 第 6 节）。 */
  effects?: FileEffect[];
  /** effects 是否列全；改动超过 500 项或碰了只计数的目录（.git/、node_modules/）时为 false（06 第 3.4 节）。 */
  effectsComplete: boolean;
  /** 这次调用访问过的主机（06 的过滤代理记录）。 */
  netHosts?: string[];
  exitCode?: number;
  error?: { kind: ToolErrorCode; message: string };
  /** 工具要求循环在两步之间等待（04 第 3.5 节）。 */
  yield?: { on: WaitTarget; deadline?: EpochMs };
  /** 06 写的 sandbox.denied 的序号（04 第 5.6 节）。 */
  sandboxDenied?: Seq[];
}

export type ToolResultPart =
  | { kind: 'text'; text: string }
  | { kind: 'image'; blob: BlobRef }
  /** 太大或不能直接给模型的内容。 */
  | { kind: 'ref'; blob: BlobRef; note: string };
