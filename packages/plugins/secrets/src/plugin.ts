// Inline Plugins builtin.secrets (02 Section 5.1, 5.4): To occupy protected positions secrets...on startup secret.:: Events, so requires journal
// (Consorture order)journal Yes.secrets Before, 02 Section 7.2. Random numbers only ctx.secureRandom The real source is in the assembly.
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
