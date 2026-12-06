// H1 Full release automatic expiration (05 Section 2.5; default switch): cut to full release for 2 hours on the switch or on the opening,
// All the underlying tasks (one less) that start after start-up have been completed, whichever is first; policy Write policy.mode_changed
// (to: workspace_auto, the system is initiated; time is only used Clock.sleep (CR-08).
// Cut back or shut down.H1 Just cancel the clock.
import type { ApprovalMode, EpochMs, EventEnvelope } from '@product/protocol';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';
import type { PolicyTaskView, PolicyWorld } from './state.js';

export const FULL_ACCESS_MS = 2 * 60 * 60 * 1000;

const ENDED: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);
const TASK_EVENTS: ReadonlySet<string> = new Set([
  'task.created', 'task.completed', 'task.failed', 'task.stopped', 'task.cancelled',
]);

type ModeTracked = { value: ApprovalMode; since?: EpochMs };

function armed(core: Core): boolean {
  return core.mode() === 'full_access' && core.state.settings.hardening.fullAccessExpiry;
}

/** How long until it's over: the one that completely lets go as it is.mode.since;no since It's two hours from now.*/
function remainingMs(core: Core): number {
  const mode = core.world().mode as ModeTracked;
  if (mode.since === undefined) return FULL_ACCESS_MS;
  return Math.max(0, FULL_ACCESS_MS - (core.deps.clock.now() - mode.since));
}

function roots(world: PolicyWorld): PolicyTaskView[] {
  return Object.values(world.tasks ?? {}).filter((t) => t.root !== undefined && t.parentId === null);
}

/**
 * The mission involved in the complete liberalization: already under way at the time of opening (created earlier than mode.since The government has also been able to provide information on the situation of the people of the country, and has not yet finished or ended after the opening.
 * Plus, when it opens, it starts. No one's on two hours.
*/
function involved(core: Core): PolicyTaskView[] {
  const since = (core.world().mode as ModeTracked).since ?? core.deps.clock.now();
  return roots(core.world()).filter((t) => {
    if (t.ts >= since) return true;
    return !ENDED.has(t.status.value) || t.status.since >= since;
  });
}

function rootsFinishedFirst(core: Core): boolean {
  const list = involved(core);
  return list.length > 0 && list.every((t) => ENDED.has(t.status.value));
}

async function fallback(core: Core): Promise<void> {
  if (!armed(core)) return;
  await core.append([draft('policy.mode_changed', { from: 'full_access', to: 'workspace_auto' }, SYSTEM, {})]);
}

export function watchH1(core: Core): { arm: () => void } {
  let stop: AbortController | undefined;

  const cancel = (): void => {
    stop?.abort();
    stop = undefined;
  };

  const fallNow = (): void => {
    cancel();
    // Different: Lined stabbing when you see the underlying mission finished; failure to write may be the first cut elsewhere.
    void core.serial(() => fallback(core)).catch((error: unknown) => {
      if (!isGuardRejection(error)) throw error;
    });
  };

  const arm = (): void => {
    cancel();
    if (!armed(core)) return;
    if (rootsFinishedFirst(core)) {
      fallNow();
      return;
    }
    const ctl = new AbortController();
    stop = ctl;
    const wait = remainingMs(core);
    void core.deps.clock.sleep(wait, ctl.signal).then(
      () => {
        if (ctl.signal.aborted) return;
        void core.serial(async () => {
          if (ctl.signal.aborted || !armed(core)) return;
          await core.append([draft('policy.mode_changed', { from: 'full_access', to: 'workspace_auto' }, SYSTEM, {})]);
        }).catch((error: unknown) => {
          // Expected failure: serial tasks may remain in line after cancellation; other errors
          if (!(ctl.signal.aborted && error === ctl.signal.reason)) throw error;
        });
      },
      (error: unknown) => {
        if (!(ctl.signal.aborted && error === ctl.signal.reason)) throw error;
      },
    );
  };

  core.watchers.push((event: EventEnvelope) => {
    if (event.type === 'policy.mode_changed' || event.type === 'policy.settings_changed') {
      arm();
      return;
    }
    if (!TASK_EVENTS.has(event.type) || !armed(core)) return;
    if (rootsFinishedFirst(core)) fallNow();
  });

  return { arm };
}
