// 位置“审批与权限”（05 第 4.1、9.1、12 节），受保护；内置实现在 plugins/policy。
// 归类结果、规则码、授权、设置、请求与回答都嵌在事件数据里，在 protocol；这里只有判定的输入输出和三个接口。
// GrantState、ApprovalState 是 WorldState 的一部分（05 第 13.1 节），在 projection；contracts 只依赖 protocol，
// 所以同 Journal<S> 写成类型参数（暂定，缺口报架构师）：插件按 PolicyEngine<ApprovalState> 使用。
import type {
  ActionCategory, ActorRef, AgentId, ApprovalAnswer, ApprovalId, ApprovalMode, ApprovalRequest, AskOptions, AssignmentId,
  AbortReason, BrowserRequestBlockedData, ClassifiedAction, ComputerSessionId, DeclaredEffect, DesktopAppBlockedData,
  Grant, GrantId, GrantScope, McpServerId, PermissionCeiling, PlanId, PolicyDecision, PolicyPlatformData, PolicySettings,
  ResolvedPath, RuleCode, SandboxDeniedData, Seq, SiteRule, TaskId, ToolCallFacts, ToolCallId, TrustLevel, Layer,
} from '@product/protocol';
import type { ExecBoundary } from '../exec/sandbox.js';
import type { PageSignals } from '../exec/browser.js';
import type { ElementProbe } from './probe.js';

/** 判定的输入：除 declaredEffect 外全是本产品代码算出的事实（4.1）。 */
export interface PolicyInput {
  agentId: AgentId; rootTaskId: TaskId; assignmentId?: AssignmentId;
  subject:
    | { kind: 'tool_call'; toolCallId: ToolCallId; tool: string; providerTrust: TrustLevel;
        baseCategory: ActionCategory; facts: ToolCallFacts; declaredEffect?: DeclaredEffect; argsHash: string; retryOf?: ToolCallId }
    | { kind: 'dispatch'; toolCallId: ToolCallId; signals: DispatchSignals;
        /** 取自这次调用的 tool.call_requested。 */
        call: { tool: string; baseCategory: ActionCategory; facts: ToolCallFacts; declaredEffect?: DeclaredEffect; argsHash: string };
        /** 开始前那条 policy.decided 的 actions。 */
        preActions: ClassifiedAction[] }
    | { kind: 'interception'; record: Interception;
        /** 拦下的是工具调用时取自它的 tool.call_requested，求命令键用。 */
        call?: { tool: string; facts: ToolCallFacts; argsHash: string } }
    | { kind: 'mcp_connect'; serverId: McpServerId; configHash: string; summary: string };
}

/** 派发前复核的信号（4.4）；host_write：第三方插件经 host.workspace.write 写入前（3.7）。 */
export type DispatchSignals =
  | { layer: 'browser'; page: PageSignals }
  | { layer: 'desktop'; probe: ElementProbe }
  | { layer: 'host_write'; path: ResolvedPath };

export interface PolicyVerdict {
  decision: PolicyDecision;
  /** 决定结果的那条规则、那个动作的类别。 */
  rule: RuleCode; category: ActionCategory;
  /** 全部归类结果。 */
  actions: ClassifiedAction[];
  /** 有效档位（2.2）。 */
  mode: ApprovalMode;
  /** 命中的授权；命中的“只这一次”批准（6.4）。 */
  grantId?: GrantId; approvalId?: ApprovalId;
  /** 先问时：每个要问的动作可选的范围和对象（6.2、8.1）。 */
  ask?: AskOptions;
  /** 给模型看的结果说明，系统按规则生成。 */
  agentText: string;
}

/** 判定要用的状态，由推算得到（第 13 节），只读。ceiling 是这个 Agent 在这个根任务里的有效上限（第 7 节）。 */
export interface PolicyView<G extends Grant = Grant, A extends { approvalId: ApprovalId; request: ApprovalRequest } = { approvalId: ApprovalId; request: ApprovalRequest }> {
  mode: ApprovalMode; ceiling: PermissionCeiling;
  /** 有效的授权；已批准、还没用掉的“只这一次”（6.4）。 */
  grants: G[]; onceApprovals: A[];
  workspace: string; scratch: string; platform: PolicyPlatformData; settings: PolicySettings;
  /** 本机的路径与身份，启动时从平台清单取、展开 06b 第 9 节的路径变量后的值，运行中不变。 */
  machine: {
    home: string; dataDir: string; appRoot: string;
    systemWriteProtected: string[];
    tempWritable: string[];
    selfAppIds: string[];
  };
  /** 设置项 exec.netAllowAll。 */
  netAllowAll: boolean;
  /** 本机服务的地址（3.6）。 */
  productEndpoints: { host: string; port: number }[];
}

/** 判定函数。纯函数：不读时钟、不用随机数、不做 I/O。 */
export type Decide = (input: PolicyInput, view: PolicyView) => PolicyVerdict;

/** 06 报来的拦截（9.1）。 */
export type Interception =
  | { kind: 'sandbox'; seq: Seq; denial: SandboxDeniedData }
  | { kind: 'navigation'; seq: Seq; block: BrowserRequestBlockedData }
  | { kind: 'app'; seq: Seq; blocked: DesktopAppBlockedData };

/** decidedSeq：管线用作 tool.call_started 的 cause；outcome：先问、交给你时等到回答或作废。 */
export interface Judgement {
  verdict: PolicyVerdict; decidedSeq: Seq; approvalId?: ApprovalId; outcome?: Promise<ApprovalOutcome>;
}
export interface ApprovalOutcome {
  decision: 'approved' | 'denied' | 'done' | 'aborted'; resolvedSeq: Seq; scope?: GrantScope; note?: string; agentText: string;
}

export interface PolicyEngine<A = unknown> {
  /** 管线第 2 步、MCP 首次连接：判定，写 policy.decided（要问时同批写 approval.requested）。 */
  judge(input: PolicyInput): Promise<Judgement>;
  /** 06 的派发前复核（4.4）。 */
  recheck(toolCallId: ToolCallId, signals: DispatchSignals): Promise<Judgement>;
  /** 06 报来的拦截（9.1）。 */
  intercept(rec: Interception): Promise<Judgement>;
  /** 同步，只读当前授权，不写事件；resolved：代理解析到的地址（5.2）。 */
  decideSite(q: { agentId: AgentId; rootTaskId: TaskId; channel: 'browser' | 'proxy'; scheme: string; host: string; port: number; url?: string;
                  resolved?: string }): PolicyDecision;
  /** 9.2。 */
  boundaryFor(q: { agentId: AgentId; rootTaskId: TaskId; toolCallId?: ToolCallId }): ExecBoundary;
  /** 有效上限（7.1）。 */
  ceilingFor(agentId: AgentId, rootTaskId?: TaskId): PermissionCeiling;
  ceilingForNewAgent(leadAgentId: AgentId, rootTaskId: TaskId, layers: Layer[]): PermissionCeiling;
  previewPlan(planId: PlanId, revision: number): { sites: SiteRule[]; problems: string[]; clipped: { itemId: string; fields: (keyof PermissionCeiling)[] }[] };
  validateSites(entries: string[]): { rules: SiteRule[]; problems: string[] };
  readonly queue: ApprovalQueue<A>;
  readonly admin: PolicyAdmin;
}

export interface ApprovalQueue<A = unknown> {
  /** 等待中的，按 seq。 */
  list(): A[];
  /**
 * 只生效一次（8.2）；不合规抛 invalid_answer，已处理过抛 already_resolved。actor 由 08 按凭据填（桌面会话、设备令牌都能答，Agent 调不到）。
 * actor 带 deviceId（手机）时：预算“不设上限”拒绝（answer_not_allowed_for_device，reason: answer_kind）；H2 开着时高风险几类拒绝（reason: hardening）；其余与桌面相同。
*/
  answer(approvalId: ApprovalId, answer: ApprovalAnswer, actor: ActorRef): Promise<void>;
  abort(sel: { toolCallId?: ToolCallId; assignmentId?: AssignmentId; agentId?: AgentId; rootTaskId?: TaskId; computerSessionId?: ComputerSessionId },
        reason: AbortReason): Promise<ApprovalId[]>;
  /** 06：挂起的对象先结束了。 */
  abandon(ref: { denialId?: string; blockId?: string }): Promise<void>;
}

/** 只给本机接口的桌面会话（08 按凭据检查）；Agent、插件都调不到。例外：手机设备令牌能调 setMode，to 不能是 full_access（2.5）。 */
export interface PolicyAdmin {
  /**
 * 切到 full_access 前由界面弹确认框（2.4），接口本身不另确认。按发起者校验：actor 带 deviceId 而 to 是 full_access 的，
 * 不写事件、直接拒绝（08 映射成 403）；挡越权靠这个校验，不靠界面藏按钮。
*/
  setMode(to: ApprovalMode, actor: ActorRef): Promise<void>;
  addGrant(g: Omit<Grant, 'grantId' | 'origin'>, actor: ActorRef): Promise<GrantId>;
  revokeGrant(grantId: GrantId, actor: ActorRef): Promise<void>;
  updateSettings(changes: Partial<PolicySettings>, actor: ActorRef): Promise<void>;
}
