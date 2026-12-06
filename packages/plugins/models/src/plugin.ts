// 内置插件 builtin.models（02 第 5.1、5.4 节）：担任“模型接入”位置，一个对象同时是 ModelGateway 和 ModelAdmin（03 第 3.1 节）。
// 启动时要读执行记录、要用密钥库和 sandbox（img.convert），所以 requires journal、secrets、sandbox（装配顺序在它们之后，02 第 7.2 节）。
// 写法和价格来源用时再从扩展点取。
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
  /** 不自带传输的写法经它发（P1-22）。 */
  http?: HttpTransport;
  /** 测试替身；产品入口用 sandbox 位置的 HelperClient.call('img.convert')。 */
  convert?: ImageConverter;
}

/**
 * 03 第 8.3 节末：test.scripted 的配置只在开发入口可用。PluginContext 里没有“开发入口”的标记，暂定按扩展点里有没有
 * test.scripted 写法判断：脚本化假模型只在测试模式下登记（03 第 14 节第 6 条），发布构建里没有它，也就存不进这种配置。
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
    /** 01 第 9.1 节第 4 步：没担任 models 位置时不补，由担任的插件补。 */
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
 * 两种内置写法（03 第 4 章）登记在扩展点 model_provider 上。暂定单独成一个内置插件：builtin.models 的清单只担任 models 位置，
 * 写法与它解耦，换写法、加写法不动模型接入本身；装配时放在 builtin.models 之前或之后都行（写法用时才取）。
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
