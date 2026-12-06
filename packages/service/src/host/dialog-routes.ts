// Select Folder (Sections 6.4; 8.2; 12)P1-23, P1-25: Hand over to the kernel channel, with the selection box for the shell system, and request to be hung to a productive effect.
// Time limit with the channel default, which is the gateway-mounted PICK_FOLDER_HOLD_MS The host's method does not capture the signal that the request is to be disconnected, and the selection box is to be closed until the deadline.
import type { CommandOutcome, HostOutcome } from '@product/contracts';
import type { PickOutcome } from '@product/kernel';
import { COMMAND_SHAPES } from '@product/protocol';
import { done, rejected, withParams, type CommandRoutes } from './outcome.js';

export interface HostDialogs {
  pickFolder(purpose: string, multiple: boolean): Promise<PickOutcome>;
}

async function picked(outcome: Promise<PickOutcome>): Promise<HostOutcome<CommandOutcome>> {
  const settled = await outcome;
  if (settled.kind === 'unavailable') return rejected('dialog_unavailable', 'guard', '没有能弹选择框的外壳（单独运行，或外壳已经不在了）');
  return done('applied', { paths: settled.kind === 'picked' ? settled.paths : null });
}

export function dialogCommands(dialogs: () => HostDialogs): CommandRoutes {
  return {
    'dialog.pickFolder': (params) => withParams('dialog', COMMAND_SHAPES['dialog.pickFolder'].params, params,
      (p) => picked(dialogs().pickFolder(p.purpose, p.multiple ?? false))),
  };
}
