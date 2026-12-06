import type { Contributed, ModelProvider, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog } from '@product/protocol';
import { MemoryJournal, ScriptedModel, modelGatewayContract, scriptedConfig } from '@product/testkit';
import { createModels } from '../src/admin.js';

function store(redactor: SecretRedactor): SecretStore & SecretRedactor {
  return {
    ...redactor,
    set: async () => ({ fingerprint: '00000000' }), remove: async () => undefined, status: async () => [], use: async () => ({ missing: true as const }),
    findByDigest: async () => null, readPluginSecret: async () => null, scanner: () => ({ find: () => [] }),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

modelGatewayContract(async (env) => ({
  impl: async (script, { redactor }) => {
    const journal = new MemoryJournal({
      clock: env.clock, ids: env.ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
      projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
    });
    const model = new ScriptedModel(script);
    const contributed: Contributed<ModelProvider> = { plugin: 'test.scripted', id: 'scripted', title: '脚本化假模型', trust: 'builtin', meta: null, impl: model };
    const { service } = await createModels({
      journal, clock: env.clock, ids: env.ids, random: env.random, secrets: store(redactor), providers: () => [contributed], priceSources: () => [],
      catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: true,
    });
    const saved = await service.saveProvider(scriptedConfig(script), { kind: 'user' });
    if (!saved.ok) throw new Error(saved.errors.map((e) => e.message).join('；'));
    return { gateway: service, journal, ref: (modelId) => ({ providerId: 'scripted', modelId }) };
  },
  close: async () => undefined,
}), { label: '模型接入本体 + ScriptedModel' });
