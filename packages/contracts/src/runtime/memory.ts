// 记忆（04 第 7 节，D-08；阶段 8）：每个 Agent 一份纯文本，每个版本存为大块内容，当前版本由最新的 memory.updated 或 memory.reverted 推出。
// 总长不超过 64 KB；内容里出现已保存的密钥就整批拒绝。
import type { AgentId, EpochMs, Seq, TeamTemplateId, ToolCallId } from '@product/protocol';

export interface MemoryStore {
  read(agentId: AgentId): Promise<{ content: string; headSeq: Seq | null }>;
  /** 写 memory.updated。 */
  update(agentId: AgentId, change: MemoryChange, by: MemoryAuthor): Promise<Seq>;
  /** 你操作：恢复到 toSeq 那次改动之前的内容，写 memory.reverted。 */
  revert(agentId: AgentId, toSeq: Seq): Promise<Seq>;
  history(agentId: AgentId): Promise<{ seq: Seq; by: MemoryAuthor['kind']; ts: EpochMs; size: number }[]>;
}

/** 对记忆的一次追加、替换或重写；也是 update_memory 工具的参数（04 第 6.2 节）。 */
export type MemoryChange =
  | { op: 'append'; text: string }
  /** old 必须恰好出现一次。 */
  | { op: 'replace'; old: string; new: string }
  | { op: 'rewrite'; text: string };

export type MemoryAuthor = { kind: 'agent'; toolCallId: ToolCallId } | { kind: 'user' } | { kind: 'template'; templateId: TeamTemplateId };
