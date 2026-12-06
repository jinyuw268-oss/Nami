// 等上游（04b 第 6.6 节）：推算里这些任务都已完成，才算交到手上。推算没有 tasks 时当还没完成。

/** 退回之后做事循环读的完成条件。不读任务标题（CR-12）。 */
export function upstreamDone(view: object, taskIds: readonly string[]): boolean {
  const tasks = Reflect.get(view, 'tasks');
  if (typeof tasks !== 'object' || tasks === null || taskIds.length === 0) return false;
  return taskIds.every((id) => {
    const task = Reflect.get(tasks, id);
    const status = typeof task === 'object' && task !== null ? Reflect.get(task, 'status') : undefined;
    return typeof status === 'object' && status !== null && Reflect.get(status, 'value') === 'completed';
  });
}
