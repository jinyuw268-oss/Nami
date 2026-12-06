// Memory (04 § 7, D-08;stage 8: each Agent A plain text, each version being a large piece of content, and the current version being updated memory.updated or memory.reverted Roll out.
// Not more than 64 KB;shows saved keys in content and reject them in bulk.
import type { AgentId, EpochMs, Seq, TeamTemplateId, ToolCallId } from '@product/protocol';

export interface MemoryStore {
  read(agentId: AgentId): Promise<{ content: string; headSeq: Seq | null }>;
  /** Write memory.updated. */
  update(agentId: AgentId, change: MemoryChange, by: MemoryAuthor): Promise<Seq>;
  /** You operate: restore to toSeq Before that change, write memory.reverted. */
  revert(agentId: AgentId, toSeq: Seq): Promise<Seq>;
  history(agentId: AgentId): Promise<{ seq: Seq; by: MemoryAuthor['kind']; ts: EpochMs; size: number }[]>;
}

/** One-time addition to memory, replacement or rewrite; also update_memory Parameters for tools (04 Section 6.2).*/
export type MemoryChange =
  | { op: 'append'; text: string }
  /** old It has to happen once.*/
  | { op: 'replace'; old: string; new: string }
  | { op: 'rewrite'; text: string };

export type MemoryAuthor = { kind: 'agent'; toolCallId: ToolCallId } | { kind: 'user' } | { kind: 'template'; templateId: TeamTemplateId };
