// Registration form for location and extension points (02 Section 5.1) and assembly order (7.2 Section), D-03. a new subparagraph should be added to read
// remote Column: Positions, remote forms of extension point to the chapter of the interface, phase 1 only, with built-in plugins, all null (Only internal plugins)
import type { PointSpec, SlotSpec } from '@product/contracts';
import type { PointId, SlotId } from '@product/protocol';

/** Section 7.2: First in the execution record, last in the interface (in the current interface)start The blogger says: ready It's only time to listen.*/
export const SLOT_ORDER: readonly SlotId[] = ['journal', 'secrets', 'policy', 'sandbox', 'models', 'runtime', 'orchestrator', 'gateway'];

const NOT_GUARANTEED = '不再由本产品保证';

export const SLOT_SPECS: Readonly<Record<SlotId, SlotSpec>> = {
  journal: {
    id: 'journal', title: '执行记录', iface: 'Journal', owner: '01', protected: true, defaultProvider: 'builtin.journal', remote: null,
    consequence: `画面是否对应真实执行，${NOT_GUARANTEED}`,
  },
  secrets: {
    id: 'secrets', title: '密钥库', iface: 'SecretStore, SecretRedactor', owner: '03', protected: true, defaultProvider: 'builtin.secrets', remote: null,
    consequence: '你的模型密钥由这个插件保管',
  },
  policy: {
    id: 'policy', title: '审批与权限', iface: 'PolicyEngine, ApprovalQueue', owner: '05', protected: true, defaultProvider: 'builtin.policy', remote: null,
    consequence: `哪些操作先问你、能不能拦下，${NOT_GUARANTEED}`,
  },
  sandbox: {
    id: 'sandbox', title: '沙箱', iface: 'SandboxLauncher, HelperClient', owner: '06', protected: true, defaultProvider: 'builtin.exec', remote: null,
    consequence: `越界能否被系统拦下，${NOT_GUARANTEED}`,
  },
  models: { id: 'models', title: '模型接入', iface: 'ModelGateway', owner: '03', protected: false, defaultProvider: 'builtin.models', remote: null },
  runtime: { id: 'runtime', title: '做事循环', iface: 'AgentRuntime, ToolRegistry', owner: '04', protected: false, defaultProvider: 'builtin.runtime', remote: null },
  orchestrator: { id: 'orchestrator', title: '协作编排', iface: 'Orchestrator', owner: '04', protected: false, defaultProvider: 'builtin.orchestrator', remote: null },
  gateway: {
    id: 'gateway', title: '本机接口', iface: 'LocalApi', owner: '08', protected: true, defaultProvider: 'builtin.gateway', remote: null,
    consequence: `谁能看、谁能下命令，${NOT_GUARANTEED}，手机上的标识由这个部件转达`,
  },
};

export const POINT_SPECS: Readonly<Record<PointId, PointSpec>> = {
  model_provider: { id: 'model_provider', title: '模型写法', iface: 'ModelProvider', owner: '03', remote: null },
  price_source: { id: 'price_source', title: '价格来源', iface: 'PriceSource', owner: '03', remote: null },
  tool: { id: 'tool', title: '工具', iface: 'ToolProvider', owner: '04', remote: null },
  computer: { id: 'computer', title: '电脑', iface: 'ComputerProvider', owner: '06', remote: null },
  subagent_provider: { id: 'subagent_provider', title: '子 Agent 提供者', iface: 'SubAgentProvider', owner: '04', remote: null },
  skill_source: { id: 'skill_source', title: '技能来源', iface: 'SkillSource', owner: '04', remote: null },
  team_source: { id: 'team_source', title: '团队来源', iface: 'TeamSource', owner: '04', remote: null },
  trigger_source: { id: 'trigger_source', title: '触发来源', iface: 'TriggerSource', owner: '04', remote: null },
  reviewer: { id: 'reviewer', title: '复核者', iface: 'Reviewer', owner: '05', remote: null },
  ui_panel: { id: 'ui_panel', title: '界面面板', iface: 'UiPanelHost', owner: '07', remote: null },
};

export function isSlotId(value: unknown): value is SlotId {
  return typeof value === 'string' && Object.hasOwn(SLOT_SPECS, value);
}

export function isPointId(value: unknown): value is PointId {
  return typeof value === 'string' && Object.hasOwn(POINT_SPECS, value);
}

/** For each location, the interface version (02 Section 2.4 Article 5) is now supported by the extension point. Phase 1 is only 1.*/
export const SUPPORTED_CONTRIBUTION_VERSION = 1;
