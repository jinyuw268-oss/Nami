// Inline Plugins builtin.models (02 Section 5.1, 5.4): as a position of "model access" one object is simultaneously ModelGateway and ModelAdmin (03 Section 3.1)
// Read the execution record on startup, use the key library and sandbox (img.convert) So, requires journal, secrets, sandbox (the sequence of assembly follows them,02 Section 7.2).
// Write and price sources are taken from extension points when available.
import { join } from 'node:path';
import type { BuiltinPlugin } from '@product/contracts';
import type { ProviderConfig } from '@product/protocol';
import { anthropicMessages } from './adapters/anthropic.js';
import type { ErrorRule } from './adapters/common.js';
import { openaiChat } from './adapters/openai-chat.js';
import { createModels, type ModelService } from './admin.js';
import { loadBundledCatalog } from './catalog.js';
import type { HttpTransport } from './gateway.js';
import { imageConverterFromHelper } from './helper-convert.js';
import { createHttpTransport } from './http.js';
import type { ImageConverter } from './images.js';
import { recoverDrafts } from './recover.js';

export interface ModelsPluginOptions {
  /** Unportable writing by it (in thousands of years)P1-22). */
  http?: HttpTransport;
  /** Test double; product entry sandbox Location HelperClient.call ('img.convert'). */
  convert?: ImageConverter;
}

/**
 * 03 At the end of section 8.3: test.scripted The configuration is available only at the development portal.PluginContext There's no sign of the "development portal" in there.
 * test.scripted Writing judgement: Script-based false models are only registered under test mode (03 Section 14 Article 6) and release structures without it cannot be stored in this configuration.
 */
export function createModelsPlugin(opts: ModelsPluginOptions = {}): BuiltinPlugin {
  let stop: (() => void) | undefined;
  let serving: ModelService | undefined;
  return {
    manifest: {
      manifestVersion: 1,
      id: 'builtin.models',
      version: '0.1.0',
      name: '模型接入',
      description: '按你的服务商配置调用模型，记下每次调用、用量和费用',
      engines: { host: '^1.0', protocol: [1] },
      requires: ['journal', 'secrets', 'sandbox'],
      contributes: [{ kind: 'slot', slot: 'models', version: 1 }],
      capabilities: [],
    },
    async start(ctx) {
      const journal = ctx.slot('journal');
      const secrets = ctx.slot('secrets');
      const catalog = loadBundledCatalog();
      const errorRules = (cfg: ProviderConfig): readonly ErrorRule[] => {
        const origin = cfg.origin;
        return origin === 'custom' ? [] : catalog.providers.find((p) => p.id === origin.catalog)?.errorRules ?? [];
      };
      const convert = opts.convert ?? imageConverterFromHelper(ctx.slot('sandbox'), {
        stagingDir: join(ctx.dataDir, 'img-convert'),
      });
      const created = await createModels({
        journal, clock: ctx.clock, ids: ctx.ids, random: ctx.random, secrets,
        providers: () => ctx.points('model_provider'), priceSources: () => ctx.points('price_source'), catalog,
        get allowScripted() {
          return ctx.points('model_provider').some((p) => p.impl.wireFormat === 'test.scripted');
        },
        http: opts.http ?? createHttpTransport({ secrets, blobs: journal.blobs, errorRules }),
        convert,
      });
      stop = created.stop;
      if (!ctx.provide('models', created.service)) {
        created.stop();
        stop = undefined;
        ctx.log.info('models 位置已绑给别的插件，内置模型接入不担任');
        return;
      }
      serving = created.service;
    },
    /** 01 Section 9.1 Step 4: Not appointed models Positions are not filled, by the occupied plugin.*/
    async recover() {
      return serving === undefined ? [] : recoverDrafts(serving.book);
    },
    async stop() {
      stop?.();
      stop = undefined;
      serving = undefined;
    },
  };
}

export const modelsPlugin: BuiltinPlugin = createModelsPlugin();

/**
 * Two inner writings (03 Chapter 4) are registered at extension points model_provider Up. tentatively separate into one internal plugin: builtin.models The list of names is available only.models Location,
 * Write to decorate it, replace it, add the model to the itself; put it when assembled builtin.models Before or after.
 */
export const modelWiresPlugin: BuiltinPlugin = {
  manifest: {
    manifestVersion: 1,
    id: 'builtin.model-wires',
    version: '0.1.0',
    name: '模型写法',
    description: 'Anthropic Messages 与 OpenAI Chat Completions 两种写法',
    engines: { host: '^1.0', protocol: [1] },
    requires: [],
    contributes: [
      { kind: 'point', point: 'model_provider', id: 'anthropic_messages', version: 1, title: anthropicMessages.displayName },
      { kind: 'point', point: 'model_provider', id: 'openai_chat', version: 1, title: openaiChat.displayName },
    ],
    capabilities: [],
  },
  async start(ctx) {
    for (const p of [anthropicMessages, openaiChat]) {
      if (!ctx.provide('model_provider', p, p.wireFormat)) ctx.log.warn(`写法 ${p.wireFormat} 没登记上`);
    }
  },
};
