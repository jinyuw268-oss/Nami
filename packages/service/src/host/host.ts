// Host Method (%1)GatewayHost Section 6.6 2: Places of areas by route to field... are taken from assembly roots as requested (Section 2.6.gateway The government has not yet taken the core to launch the assembly.
// No route, no position, no position, no field.service.not_wired, TODO (P1-13-1: The fields' in-house plugins are exported and then taken from one article to another.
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
  /** (b) the kernel ' s component report based on actual assembly (02 § 9.2), hello Bring it out.*/
  components(): ComponentsReport;
  /** No one's ever been appointed to undefined. */
  secrets(): HostSecrets | undefined;
  models(): SlotImpls['models'] | undefined;
  policy(): HostPolicy | undefined;
  orchestrator(): HostOrchestrator | undefined;
  /** Management of the kernel; pre-kernel undefined. */
  admin(): HostAdmin | undefined;
  /** The selection box for the kernel; the kernel is before the kernel, and it returns when it is running alone.unavailable. */
  dialogs(): HostDialogs;
  /** Take the order back to 202.provider.test What happened backstage: until it was done, the failure was only recorded, and it was written by itself.*/
  background: Background;
  /** Check the work folder on a task (06 Section 3.1): The assembly root is to be executed checkWorkspacePath The location of the machine at this point; world It's the calculation of the execution record.*/
  checkWorkspace(path: string, world: unknown): WorkspaceCheck;
  /** Implementation of draft areas handed over after environmental activation (06 Section 4.2); no appearance undefined. */
  scratch?(): ScratchAdmin | undefined;
}

interface Domain {
  /** There's a man in position.*/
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
