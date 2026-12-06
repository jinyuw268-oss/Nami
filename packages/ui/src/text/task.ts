// The root mission's state and the fixed word "continue" (07, sect. 8.4, 12.2) are all system-written; position and appearance are re-tuned with the second design.
import type { RootPhase } from '../store/select/rootTask.js';

export const TASK_TEXTS = Object.freeze({
  interrupted: (at: string): string => `因本机服务重启而中断（${at}）`,
  resume: '继续',
  pause: '暂停',
  stop: '停止',
  stopTask: '停止这个任务',
  stopAgent: '停止这个 Agent',
  retry: '重试',
  cancelTask: '取消',
  reassign: '改派',
  carryEvidence: '带上上一任的情况',
  carryNone: '不带',
  reassignConfirm: '确认改派',
  reassignClose: '不改了',
  filesStay: '这些文件留在工作文件夹里，不会回滚',
  pickAgent: '选一个 Agent',
  existingAgent: '已有的 Agent',
  newAgent: '新建 Agent',
  agentName: '名字',
  roleTitle: '岗位',
  roleDuties: '职责',
  pickModel: '选一个模型',
  layerFs: '文件',
  layerBrowser: '浏览器',
  layerDesktop: '桌面',
  // No resumption of the entire mission, subject to confirmation (Section 8.4 of 07).
  stopAsk: '停止整个任务？停止以后不可恢复。',
  stopConfirm: '确定停止',
  stopCancel: '不停了',
  // Ash (07 Section 2.2).
  notYet: '（还没开放）',
});

// 07 Section 6 mission state called: "Closed" after the whole mission, "Stop" is the other.
const PHASE_TEXT: Readonly<Record<Exclude<RootPhase, 'interrupted'>, string>> = Object.freeze({
  running: '进行中',
  paused: '已暂停',
  completed: '已完成',
  failed: '出错待处理',
  stopped: '已停下（等你处理）',
  cancelled: '已取消',
});

/** Status on sub-mission card (Section 6.2 of 07).*/
export const CARD_STATUS: Readonly<Record<'pending' | 'ready' | 'running' | 'completed' | 'failed' | 'stopped' | 'cancelled', string>> = Object.freeze({
  pending: '等上游',
  ready: '就绪',
  running: '进行中',
  completed: '已完成',
  failed: '出错待处理',
  stopped: '已停下（等你处理）',
  cancelled: '已取消',
});

export const TASK_BOARD_TEXTS = Object.freeze({
  empty: '还没有任务',
  you: '你',
  reassignedFrom: '改派自',
  dispatched: '派出：',
  reportsTo: '回给：',
  moreOutputs: (n: number): string => `等 ${n} 份`,
  planned: '未开始（计划中）',
  summary: '主管汇总交付',
  leadCount: (n: number): string => `主管中途改过 ${n} 次`,
  leadAdded: (revision: number): string => `主管中途加的 · 第 ${revision} 版`,
  leadRemoved: (revision: number): string => `主管中途删了 · 第 ${revision} 版`,
  leadChanged: (revision: number): string => `主管中途改了 · 第 ${revision} 版`,
  ask: '问',
  answer: '答',
});

/** State of the place next to the title: Interrupted writing breaks (at It's time to write.*/
export function phaseText(phase: RootPhase, at: string): string {
  return phase === 'interrupted' ? TASK_TEXTS.interrupted(at) : PHASE_TEXT[phase];
}
