// Map of position and extension points to chapter interfaces ImplOf (02 Section 5.4, table in Section 5.1)
// Chapter interfaces merged by block contracts♪ The lines that combine together are right here to fill ♪ ♪ it's not done yet ♪never: provide I can't give it in.slot ( ) There's no available.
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

/** Location (only one person at the same time).*/
export interface SlotImpls {
  journal: JournalCore;
  gateway: LocalApi;
  /** Section 3.1: The person who is the object of the act is ModelGateway and ModelAdmin This is where the main interface is to be located.*/
  models: ModelGateway & ModelAdmin;
  /** Section 5.1: The incumbent achieves two interfaces simultaneously with one object (architect 2026-11-12 fixed).*/
  secrets: SecretStore & SecretRedactor;
  /** tentatively 02 Section 5.1"AgentRuntime, ToolRegistry" ♪ Take a picture ♪secrets The term "person" is defined as the person who, with one object, achieves two interfaces at the same time (the method is not heavy).*/
  runtime: AgentRuntime & ToolRegistry;
  orchestrator: Orchestrator;
  /** tentatively 02 Section 5.1"SandboxLauncher, HelperClient" ♪ Take a picture ♪secrets, runtime The term "person" is defined as the person who, with one object, achieves two interfaces at the same time (the method is not heavy).*/
  sandbox: SandboxLauncher & HelperClient;
  /** tentatively 02 Section 5.1"PolicyEngine, ApprovalQueue" The queue is...PolicyEngine.queue The incumbent gave one to PolicyEngine That's all.*/
  policy: PolicyEngine;
}

/** Extension point (can be accomplished multiple times at the same time).*/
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
 * Position to the face of the other plugins (02 Section 5.4): ctx.slot Return it.ImplOf The incumbent.provide Submitted by; execution record-holders delivered JournalCore,
 * The other plugs are tied to the core.source It's...Journal No, I don't.appendAs, clearAll; the rest of the position is the same.
*/
export type ViewOf<K extends SlotId> =
  K extends keyof SlotImpls ? SlotViews[K] : K extends keyof PointImpls ? PointImpls[K] : never;

/** Write with ImplOf Same branch, the incumbent's.ImplOf) to be seen directly as a separate plugin (ViewOf Get out of here, kernel.slot ( ) Don't push.*/
export interface SlotViews extends Omit<SlotImpls, 'journal'> {
  journal: Journal;
}
