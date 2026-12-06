// 替身模型接入的插件入口：FakeModelGateway 担任“模型接入”位置（插件标识 test.fake-model，03 第 14 节），K 列进替身清单。
// 只给测试用（11 第 3.3 节第二道查法）：打包产物里不该出现这个文件。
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

/** 与 builtin.models 一样要 journal、secrets（secrets 只当脱敏器用）；models 位置已被别的插件担任时不担任，记一行日志。 */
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
