// 位置和扩展点到各章接口的映射 ImplOf（02 第 5.4 节，表见 5.1 节）。
// 各章的接口按块合并进 contracts，合并一块就在这里补上它的那几行；还没补的取 never：provide 交不进去，slot() 也拿不到可用的东西。
import type { PointId, SlotId } from '@product/protocol';
import type { ComputerProvider, HelperClient, SandboxLauncher } from '../exec/index.js';
import type { PolicyEngine, Reviewer } from '../policy/index.js';
import type { LocalApi } from '../gateway/index.js';
import type { Journal, JournalCore } from '../journal/index.js';
import type { Orchestrator, SubAgentProvider, TeamSource, TriggerSource } from '../orchestrator/index.js';
import type { ModelAdmin, ModelGateway, ModelProvider, PriceSource } from '../models/index.js';
import type { SecretRedactor, SecretStore } from '../secrets/index.js';
import type { AgentRuntime, SkillSource } from '../runtime/index.js';
import type { ToolProvider, ToolRegistry } from '../tools/index.js';

/** 位置（同一时间只有一个担任者）。 */
export interface SlotImpls {
  journal: JournalCore;
  gateway: LocalApi;
  /** 03 第 3.1 节：担任者一个对象同时是 ModelGateway 和 ModelAdmin，本机接口的设置路由从这里取。 */
  models: ModelGateway & ModelAdmin;
  /** 02 第 5.1 节：担任者一个对象同时实现两个接口（架构师 2026-11-12 定）。 */
  secrets: SecretStore & SecretRedactor;
  /** 暂定：02 第 5.1 节写“AgentRuntime、ToolRegistry”，照 secrets 的定法，担任者一个对象同时实现两个接口（方法名不重）。 */
  runtime: AgentRuntime & ToolRegistry;
  orchestrator: Orchestrator;
  /** 暂定：02 第 5.1 节写“SandboxLauncher、HelperClient”，照 secrets、runtime 的定法，担任者一个对象同时实现两个接口（方法名不重）。 */
  sandbox: SandboxLauncher & HelperClient;
  /** 暂定：02 第 5.1 节写“PolicyEngine、ApprovalQueue”，队列是 PolicyEngine.queue，担任者给一个 PolicyEngine 即可。 */
  policy: PolicyEngine;
}

/** 扩展点（可以同时有多个实现）。 */
export interface PointImpls {
  model_provider: ModelProvider;
  price_source: PriceSource;
  tool: ToolProvider;
  computer: ComputerProvider;
  reviewer: Reviewer;
  subagent_provider: SubAgentProvider;
  skill_source: SkillSource;
  team_source: TeamSource;
  trigger_source: TriggerSource;
}

export type ImplOf<K extends SlotId | PointId> =
  K extends keyof SlotImpls ? SlotImpls[K] : K extends keyof PointImpls ? PointImpls[K] : never;

/**
 * 位置给别的插件看到的面（02 第 5.4 节）：ctx.slot 返回它。ImplOf 是担任者 provide 交的；执行记录的担任者交 JournalCore，
 * 别的插件拿到的是内核绑好自己 source 的 Journal，没有 appendAs、clearAll；其余位置两者相同。
*/
export type ViewOf<K extends SlotId> =
  K extends keyof SlotImpls ? SlotViews[K] : K extends keyof PointImpls ? PointImpls[K] : never;

/** 写成与 ImplOf 同样的分支，担任者交的（ImplOf）才能直接当作别的插件看到的（ViewOf）给出去，内核的 slot() 不用强转。 */
export interface SlotViews extends Omit<SlotImpls, 'journal'> {
  journal: Journal;
}
