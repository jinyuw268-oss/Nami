// Event cache of the task view (07 Section 3.1 4): taken by root task split events.list And both types of output are different.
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
    // Intended failure: history cannot read for a while. What has been taken is not a complete copy.
    if (!(error instanceof ApiError)) throw error;
    return [];
  }
}
