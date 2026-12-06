// 设置里命令沙箱的四项（08 第 6.7 节的 exec.*；06 第 4.2 节）：内置执行部件每条命令现取，判定视图的 netAllowAll、建任务时的工作文件夹检查
// 读同一处。推算是 projection 的（B4），这里只从执行记录的视图里取出 settings 交给它；路径是用户写的原样。
import type { ExecSettings } from '@product/exec';
import { commandSandboxSettings as fromWorld, type Settings } from '@product/projection';

function settingsOf(view: unknown): Readonly<Settings> {
  if (typeof view !== 'object' || view === null || !('settings' in view)) return {};
  const { settings } = view;
  return typeof settings === 'object' && settings !== null ? settings as Readonly<Settings> : {};
}

export function commandSandboxSettings(view: unknown): ExecSettings {
  return fromWorld({ settings: settingsOf(view) });
}
