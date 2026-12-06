// Circumstances 1-ask (04b Section 7 "Questioning": Default Agent Catch scripts 1-ask First ask User, stop and wait.
// Users are awakened, answer next call, write greeting.txt Again.deliver;run until the mission is completed or failed.
import type { EventEnvelope, MessageId, TaskId } from '@product/protocol';
import { SeededIds } from '@product/testkit';
import { startSolo, taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const ASK_REQUEST = '在工作文件夹里新建 greeting.txt，写一句英文问候';
export const ANSWER = '美式';

export interface AskRun { taskId: TaskId; questionId: MessageId; answerId: MessageId; events: EventEnvelope[] }

function waitingOn(events: readonly EventEnvelope[]): MessageId | undefined {
  for (const e of events) {
    if (isEvent(e, 'agent.waiting_started') && e.data.on.kind === 'reply' && e.data.on.fromAgentId === 'user') return e.data.on.messageId;
  }
  return undefined;
}

export async function askThenDeliver(s: Scenario): Promise<AskRun> {
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, ASK_REQUEST);
  const asked = await s.until((all) => waitingOn(all) !== undefined || taskEnded(taskId)(all));
  const questionId = waitingOn(asked);
  if (questionId === undefined) throw new Error(`没停下来等回答：${asked.slice(-8).map((e) => e.type).join(', ')}`);
  // Clients messageId (04b Section 14: Staggering of seeds and scripts before you can hit the number of your own.
  const answerId = new SeededIds({ seed: s.script.ids.seed + 1, clock: s.clock }).next('msg');
  await s.orchestrator().answer({ messageId: answerId, inReplyTo: questionId, body: ANSWER }, USER);
  return { taskId, questionId, answerId, events: await s.until(taskEnded(taskId)) };
}
