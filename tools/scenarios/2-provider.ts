// Scene 2-provider (12 Section 5.5 2-16; 04b Section 8: FakeSubAgentProvider Access subagent_provider
// Programme provider=fake, the module can be assigned and returned without change (started / progress_reported / completed / reported).
import fs from 'node:fs';
import path from 'node:path';
import { json, parseJson, type EventEnvelope, type PlanId, type TaskId } from '@product/protocol';
import { fakeSubAgentPlugin, loadProviderScript, type ProviderScript } from '@product/testkit';
import { startAdhoc, stopRoot, waitProposed } from './2-plan.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const PROVIDER_SCRIPT = '2-provider';
export const PROVIDER_REQUEST = '一项交给外部替身，验分派与回传';

export { startAdhoc, stopRoot, waitProposed };

export async function confirmFirst(s: Scenario, planId: PlanId): Promise<void> {
  await s.orchestrator().confirmPlan(planId, 1, USER);
}

/** Read it.fixtures/scripts/2-provider.provider.json. */
export function loadFakeProviderScript(root: string): ProviderScript {
  const text = fs.readFileSync(path.join(root, 'fixtures', 'scripts', '2-provider.provider.json'), 'utf8');
  const parsed = parseJson(text, json());
  if (!parsed.ok) throw new Error(`2-provider.provider.json 不合格：${parsed.issues.map((i) => i.message).join('；')}`);
  return loadProviderScript(parsed.value);
}

/** It's for the scenery.FakeSubAgent Plugin (extension point)subagent_provider, id=fake). */
export function fakeProviderPlugin(root: string) {
  return fakeSubAgentPlugin({ script: loadFakeProviderScript(root), id: 'fake' });
}

/** Submission itemId=ext → taskId. */
export function childTask(events: readonly EventEnvelope[], rootTaskId: TaskId): TaskId {
  for (const e of events) {
    if (!isEvent(e, 'task.created') || e.data.parentId !== rootTaskId) continue;
    if (e.data.planItemId === 'ext') return e.data.taskId;
  }
  throw new Error('缺子任务 ext');
}

function initialWork(events: readonly EventEnvelope[], taskId: TaskId): EventEnvelope<'assignment.created'> | undefined {
  for (const e of events) {
    if (isEvent(e, 'assignment.created') && e.data.purpose === 'work' && e.data.reason === 'initial' && e.data.taskId === taskId) {
      return e;
    }
  }
  return undefined;
}

/** The double has been returned: initial I have a job assignment.started, progress, completed, reported. */
export function fakeDelivered(events: readonly EventEnvelope[], rootTaskId: TaskId): boolean {
  let childId: TaskId;
  try {
    childId = childTask(events, rootTaskId);
  } catch (error) {
    // The project is not yet written, but it is not yet written.until Keep waiting.
    if (error instanceof Error && error.message === '缺子任务 ext') return false;
    throw error;
  }
  const created = initialWork(events, childId);
  if (created === undefined || created.data.provider !== 'fake') return false;
  const id = created.data.assignmentId;
  const started = events.some((e) => isEvent(e, 'assignment.started') && e.data.assignmentId === id);
  const progress = events.some((e) => isEvent(e, 'assignment.progress_reported') && e.scope.assignmentId === id);
  const completed = events.some((e) => isEvent(e, 'assignment.completed') && e.data.assignmentId === id);
  const reported = events.some((e) => isEvent(e, 'assignment.reported') && e.data.assignmentId === id);
  return started && progress && completed && reported;
}

/** 2-16 journal: provider=fake The assignment is sent back to the person; the work folder is produced; the built-in model is not working for it.*/
export function judgeProvider(
  events: readonly EventEnvelope[],
  rootTaskId: TaskId,
  workspace: string,
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const childId = childTask(events, rootTaskId);
  const created = initialWork(events, childId);
  if (created === undefined) {
    problems.push('缺子任务 initial 干活委派');
    return { notes, problems };
  }
  if (created.data.provider !== 'fake') problems.push(`assignment.created.provider 应为 fake，实际 ${created.data.provider}`);
  else notes.push('assignment.created.provider=fake');

  const agent = events.find((e) => isEvent(e, 'agent.created') && e.data.agentId === created.data.assigneeAgentId);
  if (agent === undefined || !isEvent(agent, 'agent.created')) problems.push('缺外部甲 agent.created');
  else if (agent.data.providerId !== 'fake') problems.push(`agent.created.providerId 应为 fake，实际 ${agent.data.providerId}`);
  else notes.push('agent.created.providerId=fake');

  const id = created.data.assignmentId;
  if (!events.some((e) => isEvent(e, 'assignment.started') && e.data.assignmentId === id)) {
    problems.push('没有 assignment.started');
  } else notes.push('assignment.started');

  const progress = events.filter((e): e is EventEnvelope<'assignment.progress_reported'> => (
    isEvent(e, 'assignment.progress_reported') && e.scope.assignmentId === id
  ));
  if (progress.length === 0) problems.push('没有 assignment.progress_reported');
  else if (progress.some((e) => e.data.providerId !== 'fake')) {
    problems.push('progress_reported.providerId 不是 fake');
  } else if (progress.some((e) => e.provenance !== 'external')) {
    problems.push('progress_reported.provenance 应为 external');
  } else notes.push(`assignment.progress_reported ${progress.length} 条（external）`);

  if (!events.some((e) => isEvent(e, 'assignment.completed') && e.data.assignmentId === id)) {
    problems.push('没有 assignment.completed');
  } else notes.push('assignment.completed');

  if (!events.some((e) => isEvent(e, 'assignment.reported') && e.data.assignmentId === id)) {
    problems.push('没有 assignment.reported');
  } else notes.push('assignment.reported');

  if (!events.some((e) => isEvent(e, 'task.completed') && e.data.taskId === childId)) {
    problems.push('子任务没有 task.completed');
  } else notes.push('子任务 task.completed');

  const outPath = path.join(workspace, 'out.txt');
  if (!fs.existsSync(outPath)) problems.push('工作文件夹没有 out.txt');
  else {
    const body = fs.readFileSync(outPath, 'utf8');
    if (!body.includes('from-fake-provider')) problems.push(`out.txt 内容不对：${JSON.stringify(body)}`);
    else notes.push('out.txt 由替身写出');
  }

  const modelStarted = events.some((e) => (
    isEvent(e, 'model.call_started') && e.scope.agentId === created.data.assigneeAgentId
  ));
  if (modelStarted) problems.push('外部甲不应走内置模型调用');
  else notes.push('外部甲无内置 model.call_started');

  return { notes, problems };
}
