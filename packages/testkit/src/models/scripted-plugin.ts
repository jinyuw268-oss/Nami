// 脚本化假模型的插件入口：ScriptedModel 登记在扩展点 model_provider 上（写法 test.scripted，03 第 14 节第 6 条），
// 配 builtin.models 跑真的模型接入本体；K 列进替身清单。只给测试用（11 第 3.3 节第二道查法）：打包产物里不该出现这个文件。
import type { BuiltinPlugin } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { ScriptedModel, type ModelScript } from './scripted.js';

markTestOnly('@@test-only@@/scripted-model');

export const SCRIPTED_MODEL_PLUGIN = 'test.scripted-model';

/** model() 交出这次登记的 ScriptedModel，测试读它的 violations。 */
export function scriptedModelPlugin(script: ModelScript): BuiltinPlugin & { readonly model: () => ScriptedModel } {
  const model = new ScriptedModel(script);
  return {
    manifest: {
      manifestVersion: 1,
      id: SCRIPTED_MODEL_PLUGIN,
      version: '0.1.0',
      name: '脚本化假模型',
      description: '按脚本回话的模型写法 test.scripted，只给测试用',
      engines: { host: '^1.0', protocol: [1] },
      requires: [],
      contributes: [{ kind: 'point', point: 'model_provider', id: model.wireFormat, version: 1, title: model.displayName }],
      capabilities: [],
    },
    async start(ctx) {
      if (!ctx.provide('model_provider', model, model.wireFormat)) ctx.log.warn(`写法 ${model.wireFormat} 没登记上`);
    },
    model: () => model,
  };
}
