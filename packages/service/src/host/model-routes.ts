// Paths to access by model (08 Section 6.3, 6.4; 03 Section 3.1): Query models.list devices readable; settings (ModelAdmin and catalog.providers The blog is a very popular blog.
// budget.set Equipment can also (value-restriction)gateway I've been sentenced.
// Back void Setup Method When Rejected ConfigRejected Press name Recognized transposed 422 contracts♪ I'm not gonna let you go ♪
// prices.setManual Request body is {entries: PriceEntry}, click the entry protocol It's...priceEntry Verify.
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
    // Expected failure: set-up unsatisfactory (03 § 8.7 )
    if (isConfigRejected(error)) return rejected('models.config_rejected', 'invalid', error.message, { errors: asJson(error.errors) });
    throw error;
  }
}

/** Take the order back to 202 and do it backstage.HostWiring.background): signal Send it when the service starts to stop.*/
export type Background = (label: string, run: (signal: AbortSignal) => Promise<unknown>) => void;

/** Section 6.3 models.list: ModelGateway.models (a) As is, equipment is readable; catalog.providers: Server and configuration template in built-in directory*/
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
    // Section 6.4: Take it back 202, and the results are on the order.provider.connection_tested.
    // I'll give you the stop service signal.testConnection: Cancel not writing provider.connection_tested (D# I'm not sure I'm gonna be able to do this #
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
