// builtin.exec 的组装（02 第 5.1 节；F 的计划文档“怎么列进生产清单（给 K）”）：settings() 每条命令现读执行记录里的设置，
// 所以等插件启动、拿到 journal 位置以后才读得到。
import type { BuiltinPlugin, Journal } from '@product/contracts';
import { createExecPlugin, type ExecPluginOptions } from '@product/exec';
import { scratchPort } from './scratch-port.js';
import { commandSandboxSettings } from './settings.js';

export function execPlugin(opts: Omit<ExecPluginOptions, 'settings'>): BuiltinPlugin {
  let journal: Journal | undefined;
  const inner = createExecPlugin({
    ...opts,
    settings: () => {
      if (journal === undefined) throw new Error('builtin.exec 还没启动就来读设置');
      return commandSandboxSettings(journal.view());
    },
    onScratch: (admin) => {
      if (admin === undefined) delete scratchPort.admin;
      else scratchPort.admin = admin;
    },
  });
  return {
    ...inner,
    start: async (ctx) => {
      journal = ctx.slot('journal');
      await inner.start(ctx);
    },
  };
}
