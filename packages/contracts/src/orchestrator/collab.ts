// 协作接口（04b 第 14 节）：协作工具（04 第 6 节）和子 Agent 提供者回调协作编排的唯一入口。
// 已绑定到一次委派：谁、哪个委派由协作编排填，不由调用方自报；每个会改状态的方法都是一次带前提检查的 Journal.append。
import type {
  AgentId, AgentRole, ArtifactId, EpochMs, Layer, MessageId, ModelRef, PlanChange, PlanItemInput, StatusClaim, TaskId, TextField, WaitTarget,
} from '@product/protocol';

/** 主管和你用同一种写法（04b 第 2.3 节）。 */
export type PlanChangeInput = PlanChange;

/** 负责人在 complete、deliver 里声明的产出（04b 第 2.4 节）。 */
export type DeclaredOutput =
  /** 工作文件夹内的相对路径，或你批准过写入的绝对路径。 */
  | { key?: string; kind: 'file'; path: string }
  /** 不超过 1 MB。 */
  | { key?: string; kind: 'text'; name: string; text: string }
  | { key?: string; kind: 'url'; name: string; url: string };

export interface CollabPort {
  proposePlan(items: PlanItemInput[], rationale: string): Promise<CollabResult>;
  revisePlan(changes: PlanChangeInput[], reason: string): Promise<CollabResult>;
  /** modelRef 为 null：跟随默认模型（默认 Agent 就是这样，04b 第 1.1 节）。 */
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

/** 写给模型看的结果：成功时说明发生了什么，被核对拦下时逐条列出问题；yield 要求循环在两步之间等待（04 第 3.5 节）。 */
export interface CollabResult { ok: boolean; text: string; problems?: string[]; yield?: { on: WaitTarget; deadline?: EpochMs } }
