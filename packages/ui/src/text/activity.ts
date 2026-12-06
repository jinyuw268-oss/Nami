// Top Tab, second row (07b Section 3.2. The model's name is not spelled in this sentence.
import type { EpochMs } from '@product/protocol';
import type { DisplayActivity } from '@product/projection';
import { formatElapsed } from './format.js';

function elapsed(now: EpochMs, since: EpochMs | undefined): string {
  return since === undefined ? '' : ` · 已 ${formatElapsed(now - since)}`;
}

function waited(now: EpochMs, since: EpochMs | undefined): string {
  return since === undefined ? '' : ` · 已等 ${formatElapsed(now - since)}`;
}
function oneWait(activity: Extract<DisplayActivity, { kind: 'waiting' }>, now: EpochMs, since: EpochMs | undefined): string {
  const item = activity.on[0];
  if (item === undefined) return '等待';
  switch (item.kind) {
    case 'plan_confirmation': return '等你确认方案';
    case 'subtasks': return '等下属结果';
    case 'upstream': return '等上游';
    case 'reply': return item.fromAgentId === 'user' ? `等你回答${waited(now, since)}` : `等回答${elapsed(now, since)}`;
    case 'desktop': return '排队等桌面';
    case 'user_decision':
      if (item.reason === 'interrupted') return '已中断 · 等你决定继续还是停止';
      if (item.reason === 'budget') return `已暂停 · 等你决定预算${waited(now, since)}`;
      return '已暂停 · 等你继续';
    default: return '等待';
  }
}

export function activityStatusText(activity: DisplayActivity, now: EpochMs, since?: EpochMs): string {
  switch (activity.kind) {
    case 'planned': return '未开始';
    case 'idle': return '空闲';
    case 'awaiting_model': return `等模型回复${elapsed(now, since)}`;
    case 'streaming': return activity.flowing ? '输出中' : `输出中（已停顿 ${formatElapsed(now - (since ?? now))}）`;
    case 'running_tool': return `${activity.summary}${elapsed(now, since)}`;
    case 'working': return `处理上一步结果${elapsed(now, since)}`;
    case 'awaiting_approval': return `等你批准${waited(now, since)}`;
    case 'waiting': {
      const first = oneWait(activity, now, since);
      const extra = activity.on.length - 1;
      return extra > 0 ? `${first}；等 ${extra} 项` : first;
    }
    case 'paused_by_user': return '你在操作，Agent 已暂停';
    case 'error': return `出错：${activity.summary}`;
    case 'outsourced': return `外部软件在做${elapsed(now, since)}`;
    case 'done': return '刚完成';
    case 'unreachable': return '（未知）';
    default: return '空闲';
  }
}
