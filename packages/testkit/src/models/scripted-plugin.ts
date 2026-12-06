// Plugin entry for script-based false models: ScriptedModel Register at Extension model_provider Top (written)test.scripted Section 14 (Article 6),
// Match builtin.models Run-act model access to the body; K List the doubles. Only for testing (11, Section 3.3, Second Track: This file should not be in the package.
import type { BuiltinPlugin } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { ScriptedModel, type ModelScript } from './scripted.js';

markTestOnly('@@test-only@@/scripted-model');

export const SCRIPTED_MODEL_PLUGIN = 'test.scripted-model';

/** model () Hand over this registration ScriptedModel Test it.violations. */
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
