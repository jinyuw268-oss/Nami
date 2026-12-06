// 内置插件 builtin.secrets（02 第 5.1、5.4 节）：担任受保护位置 secrets。启动时要写 secret.* 事件，所以 requires journal
// （装配顺序 journal 在 secrets 之前，02 第 7.2 节）。随机数只用 ctx.secureRandom，真实来源在装配处。
import type { BuiltinPlugin } from '@product/contracts';
import { createSecrets } from './store.js';

export const secretsPlugin: BuiltinPlugin = {
  manifest: {
    manifestVersion: 1,
    id: 'builtin.secrets',
    version: '0.1.0',
    name: '密钥库',
    description: '加密保存模型密钥、插件密钥和设备令牌的哈希，并给各出口做密钥脱敏',
    engines: { host: '^1.0', protocol: [1] },
    requires: ['journal'],
    contributes: [{ kind: 'slot', slot: 'secrets', version: 1 }],
    capabilities: [],
  },
  async start(ctx) {
    const impl = await createSecrets({ dataDir: ctx.dataDir, journal: ctx.slot('journal'), clock: ctx.clock, secureRandom: ctx.secureRandom });
    if (!ctx.provide('secrets', impl)) ctx.log.info('secrets 位置已绑给别的插件，内置密钥库不担任');
  },
};
