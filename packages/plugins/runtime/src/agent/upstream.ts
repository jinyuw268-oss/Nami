// Upstream (%)04b Section 6.6: In the calculations, these tasks were completed and the task was in hand. No calculations were made.tasks It's not finished yet.

/** The conditions for completion of the circular reading of the job when returned.CR-12). */
export function upstreamDone(view: object, taskIds: readonly string[]): boolean {
  const tasks = Reflect.get(view, 'tasks');
  if (typeof tasks !== 'object' || tasks === null || taskIds.length === 0) return false;
  return taskIds.every((id) => {
    const task = Reflect.get(tasks, id);
    const status = typeof task === 'object' && task !== null ? Reflect.get(task, 'status') : undefined;
    return typeof status === 'object' && status !== null && Reflect.get(status, 'value') === 'completed';
  });
}
