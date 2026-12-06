// 任务视图的事件缓存（07 第 3.1 节第 4 条）：按根任务分页取 events.list，两种输出片段以外的类型都要。
import { ApiError } from '@product/client';
import { coreEventCatalog, type EventEnvelope, type EventType, type EventsPage, type Seq } from '@product/protocol';

export const ROOT_EVENT_TYPES: readonly EventType[] = coreEventCatalog.types.filter((type) => !type.endsWith('_delta'));

export async function loadRootEvents(pageOf: (after: Seq | undefined) => Promise<EventsPage>): Promise<EventEnvelope[]> {
  const events: EventEnvelope[] = [];
  let cursor: Seq | undefined;
  try {
    for (;;) {
      const page = await pageOf(cursor);
      events.push(...page.events);
      const next = page.nextAfterSeq;
      if (next === undefined || (cursor !== undefined && next <= cursor)) return events;
      cursor = next;
    }
  } catch (error) {
    // 预期失败：历史暂时读不了。已取到的也不拿来冒充完整的一份。
    if (!(error instanceof ApiError)) throw error;
    return [];
  }
}
