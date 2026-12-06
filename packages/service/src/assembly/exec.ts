// builtin.exec (b) assembly (Section 5.1 of 02; F How does the plan document "to be added to the production list"K)"): settings () Each order now reads the settings in the execution record,
// So when the plug goes on, get it.journal We'll read it after the position.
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
