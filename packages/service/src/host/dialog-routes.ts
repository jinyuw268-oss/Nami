// 选文件夹（08 第 6.4 节；02 第 8.2 节；12 的 P1-23、P1-25）：交给内核通道，由外壳弹系统的选择框，请求挂起到有结果。
// 时限用通道的默认值，即网关挂起的 PICK_FOLDER_HOLD_MS。宿主方法拿不到请求断开的信号，断开以后选择框照旧等到时限。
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
