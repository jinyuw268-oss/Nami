// 推算规则共用的小件：世界状态的 recognize 只放行核心目录里的类型，规则据此按 type 收窄 data。
import type { CoreEvent, EventEnvelope } from '@product/protocol';

export function asCore(event: EventEnvelope): CoreEvent {
  return event as CoreEvent;
}

/** 按键排序后的各条记录：推算结果不能随插入顺序变（01 第 7.5 节第 2 条）。 */
export function sortedValues<T>(record: Record<string, T>): T[] {
  return Object.keys(record).sort().flatMap((key) => {
    const value = record[key];
    return value === undefined ? [] : [value];
  });
}

export function omit<T>(record: Record<string, T>, drop: string): Record<string, T> {
  const next: Record<string, T> = {};
  for (const key of Object.keys(record).sort()) {
    const value = record[key];
    if (key !== drop && value !== undefined) next[key] = value;
  }
  return next;
}

/** 改一条记录：没变就返回原对象（Projector 的约定：没变返回同一个引用）。 */
export function patch<T extends object>(record: Record<string, T>, key: string, next: NoInfer<T> | undefined): Record<string, T> {
  if (next === undefined || record[key] === next) return record;
  return { ...record, [key]: next };
}
