// Collaborative interface (PACT)04b Section 14: Collaboration tools (04 § 6) and sub-Agent The provider called back the only portal to the collaborative programming.
// A single assignment has been tied: who, which is to be filled in by collaborative organization, is not to be reported by the caller; every change in status is checked with a premise Journal.append.
import type {
  AgentId, AgentRole, ArtifactId, EpochMs, Layer, MessageId, ModelRef, PlanChange, PlanItemInput, StatusClaim, TaskId, TextField, WaitTarget,
} from '@product/protocol';

/** The director is using the same formula as you.04b Section 2.3.*/
export type PlanChangeInput = PlanChange;

/** The chief is here.complete, deliver (a) The output stated therein (a)04b Section 2.4.*/
export type DeclaredOutput =
  /** Relative path in the working folder, or absolute path you approved for writing.*/
  | { key?: string; kind: 'file'; path: string }
  /** Up to 1 MB. */
  | { key?: string; kind: 'text'; name: string; text: string }
  | { key?: string; kind: 'url'; name: string; url: string };

export interface CollabPort {
  proposePlan(items: PlanItemInput[], rationale: string): Promise<CollabResult>;
  revisePlan(changes: PlanChangeInput[], reason: string): Promise<CollabResult>;
  /** modelRef Yes null: Follow the default model (default)Agent That's it.04b Section 1.1.*/
  listAgents(): Promise<{ agentId: AgentId; name: TextField; role: AgentRole; modelRef: ModelRef | null; layers: Layer[]; busy: boolean }[]>;
  complete(outputs: DeclaredOutput[], summary: string): Promise<CollabResult>;
  deliver(summary: string, outputs?: DeclaredOutput[], artifacts?: ArtifactId[]): Promise<CollabResult>;
  fail(reason: string, summary?: string): Promise<CollabResult>;
  sendMessage(to: string, summary: string, body: string): Promise<CollabResult>;
  ask(to: string, summary: string, question: string): Promise<CollabResult>;
  reply(messageId: MessageId, summary: string, answer: string): Promise<CollabResult>;
  returnForRevision(taskId: TaskId, reason: string): Promise<CollabResult>;
  reportStatus(claims: StatusClaim[], text: string): Promise<CollabResult>;
}

/** Results written for the model: a statement of what happened when successful and an article-by-article list of problems when checked out; yield Requires a cycle to wait between two steps (04 Section 3.5).*/
export interface CollabResult { ok: boolean; text: string; problems?: string[]; yield?: { on: WaitTarget; deadline?: EpochMs } }
