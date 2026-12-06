// 宿主方法（GatewayHost，08 第 6.6 节 ②）：按路由名分给各领域。领域位置由装配根按请求取（gateway 启动时装配根还没拿到内核），
// 没接上的路由、或接上了但位置没有担任者的，回领域拒绝 service.not_wired，TODO(P1-13-1)：各领域的内置插件导出后逐条接上。
import type { CommandOutcome, GatewayHost, HostOutcome, Journal, ScratchAdmin, SlotImpls } from '@product/contracts';
import type { WorkspaceCheck } from '@product/exec';
import type { ComponentsReport, JsonValue } from '@product/protocol';
import { coreCommands, coreQueries, type CoreRouteDeps, type HostSecrets } from './core-routes.js';
import { adminCommands, type HostAdmin } from './admin-routes.js';
import { dialogCommands, type HostDialogs } from './dialog-routes.js';
import { modelCommands, modelQueries, type Background } from './model-routes.js';
import { orchestratorCommands, type HostOrchestrator } from './orchestrator-routes.js';
import { rejected, type CommandRoutes, type Handler, type QueryRoutes } from './outcome.js';
import { policyCommands, policyQueries, type HostPolicy } from './policy-routes.js';
import { scratchCommands, scratchQueries } from './scratch-routes.js';
import { worldQueries } from './world-routes.js';

export interface HostWiring extends Pick<CoreRouteDeps, 'info' | 'stop'> {
  /** 内核按实际装配算出的组件报告（02 第 9.2 节），hello 带出。 */
  components(): ComponentsReport;
  /** 没有担任者给 undefined。 */
  secrets(): HostSecrets | undefined;
  models(): SlotImpls['models'] | undefined;
  policy(): HostPolicy | undefined;
  orchestrator(): HostOrchestrator | undefined;
  /** 内核的管理操作；内核起来之前是 undefined。 */
  admin(): HostAdmin | undefined;
  /** 内核通道的选择框；通道在内核之前就有，单独运行时它回 unavailable。 */
  dialogs(): HostDialogs;
  /** 收下就回 202 的命令（provider.test）在后台做的事：不等它做完，失败只记下来，结果靠它自己写的事件。 */
  background: Background;
  /** 建任务时检查工作文件夹（06 第 3.1 节）：装配根拿执行的 checkWorkspacePath 和这一刻的本机位置拼；world 是执行记录的推算（设置在里面）。 */
  checkWorkspace(path: string, world: unknown): WorkspaceCheck;
  /** 执行环境启动后交出的草稿区（06 第 4.2 节）；没起来是 undefined。 */
  scratch?(): ScratchAdmin | undefined;
}

interface Domain {
  /** 位置此刻有担任者。 */
  readonly wired: () => boolean;
  readonly queries: QueryRoutes;
  readonly commands: CommandRoutes;
}

function notWired(name: string): Promise<HostOutcome<never>> {
  return Promise.resolve(rejected('service.not_wired', 'not_found', `${name} 还没有接到本机服务（P1-13-1）`));
}

function present<T>(slot: string, get: () => T | undefined): () => T {
  return () => {
    const found = get();
    if (found === undefined) throw new Error(`${slot} 位置没有担任者：路由只在有担任者时分过来`);
    return found;
  };
}

export function createHost(journal: Journal, wiring: HostWiring): GatewayHost {
  const secrets = (): HostSecrets => {
    const found = wiring.secrets();
    if (found === undefined) throw new Error('secrets 位置没有担任者：启动时就该失败（Z-386）');
    return found;
  };
  const core: CoreRouteDeps = { journal, secrets, info: () => wiring.info(), stop: () => { wiring.stop(); } };
  const always = (): boolean => true;
  const models = present('models', () => wiring.models());
  const domains: readonly Domain[] = [
    { wired: always, queries: coreQueries(core), commands: coreCommands(core) },
    { wired: always, queries: worldQueries(() => journal.view()), commands: {} },
    { wired: () => wiring.models() !== undefined, queries: modelQueries(models), commands: modelCommands(models, (label, run) => { wiring.background(label, run); }) },
    { wired: () => wiring.policy() !== undefined, queries: policyQueries(present('policy', () => wiring.policy())), commands: policyCommands(present('policy', () => wiring.policy())) },
    {
      wired: () => wiring.orchestrator() !== undefined, queries: {},
      commands: orchestratorCommands(present('orchestrator', () => wiring.orchestrator()), (path) => wiring.checkWorkspace(path, journal.view())),
    },
    { wired: () => wiring.admin() !== undefined, queries: {}, commands: adminCommands(present('admin', () => wiring.admin())) },
    { wired: always, queries: {}, commands: dialogCommands(() => wiring.dialogs()) },
    { wired: always, queries: scratchQueries(() => wiring.scratch?.()), commands: scratchCommands(journal, () => wiring.scratch?.()) },
  ];
  const find = <T>(pick: (d: Domain) => Readonly<Record<string, Handler<T>>>, name: string): Handler<T> | undefined => {
    const domain = domains.find((d) => Object.hasOwn(pick(d), name));
    return domain?.wired() === true ? pick(domain)[name] : undefined;
  };
  return {
    query: (name, params, actor) => find<JsonValue>((d) => d.queries, name)?.(params, actor) ?? notWired(name),
    command: (name, params, actor) => find<CommandOutcome>((d) => d.commands, name)?.(params, actor) ?? notWired(name),
    head: () => journal.head(),
    subscribe: (afterSeq, sink) => journal.subscribe(afterSeq, sink),
    components: () => wiring.components(),
  };
}
