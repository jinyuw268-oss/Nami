// The fixed text of the dialogue view (07 Section 5.2). All words written by the system; [tentative]: the question is given in the text, the interface being shown to the user and possibly to be adjusted later.
import type { AssignmentStatus } from '@product/projection';

export const CHAT_TEXTS = Object.freeze({
  title: '工作日志',
  empty: '这个任务还没有记录',
  noTask: '还没有任务；在下面交代第一件事',
  toNewTask: '交代新任务：这句话会作为一件新任务，交给下面选的 Agent',
  toLead: '给主管的补充指示（纠偏）',
  // Switches next to additional instructions.agent.instruct- Yeah.urgent.
  urgent: '立即',
  urgentMeans: '打开会取消它正在进行的模型调用',
  newTask: '新任务',
  goModelSettings: '去设置模型',
  backToChat: '返回对话',
  you: '你',
  toAgent: (name: string): string => `你 → ${name}`,
  assignment: (name: string, title: string, attempt: number): string => `已派给${name}：${title} · 第 ${attempt} 次`,
  queued: (name: string): string => `排队：等${name}空出来`,
  question: '提问',
  asked: (name: string): string => `${name}问你`,
  inReply: '回答',
  // "...by the instructions."Agent Seen any of these?includedIn I see it.
  instructionTo: (name: string): string => `你 → ${name} · 补充指示`,
  approvalNote: (name: string): string => `你 → ${name} · 批准时附的话`,
  seen: (name: string): string => `${name}看到了`,
  unseen: (name: string): string => `${name}还没看到`,
  // (tentative): Three states of question.
  waitingAnswer: '等你回答',
  answered: '已回答',
  voided: (ended: string): string => `已作废：这次分派${ended}`,
  voidedBox: '这个提问不用回答了；要补充说明，可以直接给它发指令',
  answerPlaceholder: '回答它',
  answerSend: '回答',
  instructPlaceholder: '要纠正或补充的话',
  instructSend: '发送',
  toolRunning: '进行中',
  seqTag: (seq: number): string => `#${seq}`,
});

/** Asked about the "this assignment...": how did the assignment end when asked about it (based on the end of the incident)04b Section 15: "Ended" if no end is desirable.*/
export function endedText(status: AssignmentStatus | undefined): string {
  switch (status) {
    case 'completed': return '已完成';
    case 'interrupted': return '已中断';
    case 'failed': return '已失败';
    case 'cancelled': return '已取消';
    default: return '已结束';
  }
}

export const TOOL_STATUS_TEXT: Readonly<Record<string, string>> = Object.freeze({
  requested: '已请求', awaiting_approval: '等你批准', waiting_resource: '等资源', running: '进行中',
  awaiting_dispatch_approval: '等你批准', finished: '成功', failed: '失败', rejected: '被拒', interrupted: '被打断',
});
