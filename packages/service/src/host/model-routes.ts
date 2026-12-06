// 模型接入的路由（08 第 6.3、6.4 节；03 第 3.1 节）：查询 models.list 设备可读；设置（ModelAdmin）和 catalog.providers 都只给桌面会话，
// budget.set 设备也可（取值限制 gateway 已判）。
// 返回 void 的设置方法拒绝时抛 ConfigRejected，按 name 认出转成 422（contracts 的约定），别的错误照抛。
// prices.setManual 的请求体是 { entries: PriceEntry }，条目按 protocol 的 priceEntry 校验。
import type { ConfigRejected, HostOutcome, ModelAdmin, SlotImpls } from '@product/contracts';
import { array, budgetInput, id, literal, modelRef, object, priceEntry, providerConfig, providerId, string, union } from '@product/protocol';
import { asJson, done, ok, rejected, withParams, type CommandRoutes, type QueryRoutes } from './outcome.js';

const nonEmpty = string({ minLength: 1 });
const byProvider = object({ providerId });
const testParams = object({ providerId, modelId: nonEmpty });
const setDefaultParams = object({ modelRef: union(modelRef, literal(null)) });
const pricesUpdateParams = object({ sourceId: nonEmpty });
const pricesManualParams = object({ entries: array(priceEntry) });
const budgetSetParams = object({ rootTaskId: id('tsk'), budget: union(budgetInput, literal('unlimited')) });

function isConfigRejected(error: unknown): error is ConfigRejected {
  return error instanceof Error && error.name === 'ConfigRejected' && 'errors' in error;
}

async function applying(run: () => Promise<void>): Promise<HostOutcome<never> | undefined> {
  try {
    await run();
    return undefined;
  } catch (error) {
    // 预期失败：设置不合格（03 第 8.7 节）。
    if (isConfigRejected(error)) return rejected('models.config_rejected', 'invalid', error.message, { errors: asJson(error.errors) });
    throw error;
  }
}

/** 收下就回 202 的命令在后台做的事（HostWiring.background）：signal 在本机服务开始停止时发出。 */
export type Background = (label: string, run: (signal: AbortSignal) => Promise<unknown>) => void;

/** 08 第 6.3 节 models.list：ModelGateway.models 原样给，设备可读；catalog.providers：内置目录里的服务商和配置模板。 */
export function modelQueries(models: () => SlotImpls['models'] | undefined): QueryRoutes {
  const found = (): SlotImpls['models'] => {
    const gateway = models();
    if (gateway === undefined) throw new Error('models 位置没有担任者，模型的路由不该接上');
    return gateway;
  };
  return {
    'models.list': async () => ok(asJson(found().models())),
    'catalog.providers': async () => ok(asJson(await found().catalogProviders())),
  };
}

export function modelCommands(models: () => ModelAdmin | undefined, background: Background): CommandRoutes {
  const admin = (): ModelAdmin => {
    const found = models();
    if (found === undefined) throw new Error('models 位置没有担任者，模型的路由不该接上');
    return found;
  };
  return {
    'provider.save': (params, actor) => withParams('models', providerConfig, params, async (cfg) => {
      const saved = await admin().saveProvider(cfg, actor);
      if (!saved.ok) return rejected('models.config_invalid', 'invalid', '服务商配置不合格', { errors: asJson(saved.errors) });
      return done('applied', { configHash: saved.configHash });
    }),
    'provider.remove': (params, actor) => withParams('models', byProvider, params, async (p) => {
      return await applying(() => admin().removeProvider(p.providerId, actor)) ?? done('applied');
    }),
    // 08 第 6.4 节：收下就回 202，结果靠 provider.connection_tested。
    // 停服务的信号交给 testConnection：取消了不写 provider.connection_tested（D 的）。
    'provider.test': (params, actor) => withParams('models', testParams, params, async (ref) => {
      const target = admin();
      background('连接测试', (signal) => target.testConnection(ref, actor, { signal }));
      return done('accepted');
    }),
    'models.discover': (params) => withParams('models', byProvider, params, async (p) => {
      const found = await admin().discoverModels(p.providerId);
      if ('error' in found) return rejected('models.discover_failed', 'guard', '没能列出这个服务商的模型', { error: asJson(found.error) });
      return done('applied', found);
    }),
    'models.detectLocal': (params) => withParams('models', object({}), params, async () => done('applied', await admin().detectLocal())),
    'models.setDefault': (params, actor) => withParams('models', setDefaultParams, params, async (p) => {
      return await applying(() => admin().setDefaultModel(p.modelRef, actor)) ?? done('applied');
    }),
    'prices.setManual': (params, actor) => withParams('models', pricesManualParams, params, async (p) => {
      return await applying(() => admin().setManualPrices(p.entries, actor)) ?? done('applied');
    }),
    'prices.update': (params, actor) => withParams('models', pricesUpdateParams, params, async (p) => {
      const updated = await admin().updatePrices(p.sourceId, actor);
      if ('error' in updated) return rejected('models.price_update_failed', 'guard', updated.error);
      return done('accepted', updated);
    }),
    'budget.set': (params, actor) => withParams('models', budgetSetParams, params, async (p) => {
      const budget = p.budget === 'unlimited' ? null : p.budget;
      return await applying(() => admin().setBudget(p.rootTaskId, budget, actor)) ?? done('applied');
    }),
  };
}
