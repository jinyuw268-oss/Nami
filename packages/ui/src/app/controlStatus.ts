// 某个控件上命令的状态（07 第 3.3 节）：有命令在途就是 busy；上次失败的错误写成文字（描述见 text/errors）。几个表单共用。
import type { LocalUiState } from '../store/local.js';
import { describeError } from '../text/errors.js';

export function controlStatus(local: LocalUiState, control: string): { busy: boolean; errorText?: string } {
  let busy = false;
  let errorText: string | undefined;
  for (const entry of Object.values(local.pending)) {
    if (entry.control !== control) continue;
    if (entry.error === undefined) busy = true;
    else errorText = describeError(entry.error).text;
  }
  return errorText === undefined ? { busy } : { busy, errorText };
}
