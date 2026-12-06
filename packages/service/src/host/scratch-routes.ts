// scratch.status, scratch.clear The ongoing assignment is not emptied while the draft area is being used.
import type { Journal, ScratchAdmin } from '@product/contracts';
import { id, object, type JsonValue } from '@product/protocol';
import { asJson, done, ok, rejected, withParams, type CommandRoutes, type QueryRoutes } from './outcome.js';

const LIVE = new Set(['queued', 'running', 'waiting', 'interrupted']);
const agentParams = object({ agentId: id('agt') });

export function scratchBusy(view: unknown, agentId: string): boolean {
  if (typeof view !== 'object' || view === null || !('assignments' in view)) return false;
  const assignments = (view as { assignments?: Record<string, { assigneeAgentId?: string; status?: { value?: string } }> }).assignments;
  if (assignments === undefined) return false;
  return Object.values(assignments).some((item) => item.assigneeAgentId === agentId && LIVE.has(item.status?.value ?? ''));
}

export function scratchQueries(scratch: () => ScratchAdmin | undefined): QueryRoutes {
  return {
    'scratch.status': (params) => withParams('scratch', agentParams, params, async ({ agentId }) => {
      const admin = scratch();
      if (admin === undefined) return rejected('service.not_wired', 'not_found', '草稿区还没接上');
      return ok(asJson(await admin.status(agentId)));
    }),
  };
}

export function scratchCommands(journal: Journal, scratch: () => ScratchAdmin | undefined): CommandRoutes {
  return {
    'scratch.clear': (params, actor) => withParams('scratch', agentParams, params, async ({ agentId }) => {
      if (scratchBusy(journal.view(), agentId)) return rejected('scratch_in_use', 'guard', '这个 Agent 还有进行中的工作，草稿区现在不能清空');
      const admin = scratch();
      if (admin === undefined) return rejected('service.not_wired', 'not_found', '草稿区还没接上');
      const cleared = await admin.clear(agentId, actor);
      return done('applied', { bytes: cleared.bytes } satisfies JsonValue);
    }),
  };
}
