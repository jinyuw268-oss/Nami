// Plugin portals for the double model: FakeModelGateway As Model Access (Plugin Identification)test.fake-model, 03 Section 14, K Put in the double list.
// Only for testing (11 § 3.3 2nd track): This file should not be in the package.
import type { BuiltinPlugin } from '@product/contracts';
import type { ProviderId } from '@product/protocol';
import { markTestOnly } from '../accept/test-only.js';
import { FAKE_MODEL_PLUGIN, FakeModelGateway } from './fake-gateway.js';
import type { ModelScript } from './scripted.js';

markTestOnly('@@test-only@@/fake-model');

export interface FakeModelPluginOptions {
  script: ModelScript;
  providerId?: ProviderId;
  missingCredentials?: readonly string[];
}

/** and builtin.models Same thing.journal, secrets (secrets (a) For dissensitization purposes only; models If you have a different plugin to do it, you will not be in it.*/
export function fakeModelPlugin(opts: FakeModelPluginOptions): BuiltinPlugin & { readonly gateway: () => FakeModelGateway | undefined } {
  let gateway: FakeModelGateway | undefined;
  return {
    manifest: {
      manifestVersion: 1,
      id: FAKE_MODEL_PLUGIN,
      version: '0.1.0',
      name: '替身模型接入',
      description: '按脚本回话的模型接入，只给测试用',
      engines: { host: '^1.0', protocol: [1] },
      requires: ['journal', 'secrets'],
      contributes: [{ kind: 'slot', slot: 'models', version: 1 }],
      capabilities: [],
    },
    async start(ctx) {
      const created = new FakeModelGateway({
        journal: ctx.slot('journal'), clock: ctx.clock, ids: ctx.ids, script: opts.script, redactor: ctx.slot('secrets'),
        ...(opts.providerId === undefined ? {} : { providerId: opts.providerId }),
        ...(opts.missingCredentials === undefined ? {} : { missingCredentials: opts.missingCredentials }),
      });
      if (ctx.provide('models', created)) gateway = created;
      else ctx.log.info('models 位置已绑给别的插件，替身模型接入不担任');
    },
    async stop() {
      gateway = undefined;
    },
    gateway: () => gateway,
  };
}
