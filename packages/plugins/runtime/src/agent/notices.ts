// 循环写进下一次调用的系统提示（04 第 3.4、3.6 节）。没在 04 里给出原话的标“暂定”。
import type { AssignmentJob } from '@product/contracts';
import type { NoticeKind } from '@product/protocol';

export const NOTICE_TEXT: Readonly<Partial<Record<NoticeKind, string>>> & Record<'max_tokens' | 'refused' | 'paused_calls', string> = {
  max_tokens: '上次回复被截断，请分步完成或直接调用工具',
  refused: '上一步被模型或服务商拒绝，请换个做法或调用 `fail`',
  /** 暂定：04 第 3.6 节只说“写明因暂停未执行”。 */
  paused_calls: '上一批里有调用因暂停没有执行，需要的话重新调用',
};

/** 04 第 4.8 节：本机服务重启后继续，下一次调用的系统提示。结果未知的列出调用；没有就不假装有。 */
export function restartNotice(unknown: readonly string[]): string {
  const which = unknown.length === 0
    ? '没有结果未知的工具调用。'
    : `这些工具调用结果未知，先核对再决定是否重做：${unknown.join('、')}。`;
  return `本机服务重启过。\n${which}\n等批准没做的调用和问你的提问因重启作废了，要做就重新提出。\n浏览器和桌面要重新打开并重新观察。`;
}

/** 3.4 的表：按委派的用途和角色提示该调用哪个工具来交差。 */
export function nudgeText(job: Pick<AssignmentJob, 'purpose' | 'role'>): string {
  const tool = job.purpose === 'plan' ? 'propose_plan' : job.purpose === 'consult' ? 'reply' : job.role === 'member' ? 'complete' : 'deliver';
  const how = tool === 'complete' ? '并列出产出' : tool === 'deliver' && job.role === 'solo' ? '，答案写在 summary 里' : '';
  return `已完成请调用 \`${tool}\`${how}；做不了请调用 \`fail\`；否则继续`;
}
