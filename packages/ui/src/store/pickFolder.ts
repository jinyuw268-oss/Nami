// 选工作文件夹（07 第 5.4 节）：桌面窗口里点“选择…”发 dialog.pickFolder，由外壳弹出系统的文件夹选择框；
// paths 为 null 是你取消了；单独运行时回 409 dialog_unavailable，只能手填路径。
// 不走状态容器的“命令登记”：它不产生事件，没有序号可等，结果只给调用它的那个输入框。
import { ApiError, type ApiClient } from '@product/client';
import { describeError } from '../text/errors.js';

export type PickFolderOutcome =
  | { kind: 'picked'; paths: string[] }
  | { kind: 'cancelled' }
  /** manual 为 true：界面给文本框手填路径，旁边列最近用过的（目前所有失败都这样）。 */
  | { kind: 'failed'; text: string; manual: boolean };

export async function pickFolder(client: Pick<ApiClient, 'command'>, purpose: string, multiple?: boolean): Promise<PickFolderOutcome> {
  try {
    const result = await client.command('dialog.pickFolder', multiple === undefined ? { purpose } : { purpose, multiple });
    const picked = result.data;
    if (picked === undefined) return { kind: 'failed', text: describeError(new ApiError({ code: 'bad_response', status: 200, message: '缺 data', retryable: false })).text, manual: true };
    return picked.paths === null ? { kind: 'cancelled' } : { kind: 'picked', paths: [...picked.paths] };
  } catch (error) {
    // 预期失败：接口错误（409 没有选择框、断网等）翻成文字；别的异常是缺陷，原样抛出。
    if (error instanceof ApiError) return { kind: 'failed', text: describeError(error).text, manual: true };
    throw error;
  }
}
