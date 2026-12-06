// H1 完全放开自动到期（05 第 2.5 节；默认关）：开着时切到完全放开满 2 小时，或开启时在进行、
// 开启后开工的根任务（少一个）都已结束，先到为准；policy 写 policy.mode_changed
// （to: workspace_auto，发起者为系统）；计时只用 Clock.sleep（CR-08）。
// 切回别的档位或关掉 H1 就取消计时。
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

/** 还剩多久到期：按当前完全放开那次 mode.since；没有 since 就从现在起满两小时。 */
function remainingMs(core: Core): number {
  const mode = core.world().mode as ModeTracked;
  if (mode.since === undefined) return FULL_ACCESS_MS;
  return Math.max(0, FULL_ACCESS_MS - (core.deps.clock.now() - mode.since));
}

function roots(world: PolicyWorld): PolicyTaskView[] {
  return Object.values(world.tasks ?? {}).filter((t) => t.root !== undefined && t.parentId === null);
}

/**
 * 这段完全放开里涉及的根任务：开启时已在进行的（创建早于 mode.since，且开启后仍未结束或之后才结束），
 * 加上开启后开工的。一个都没有时只靠两小时。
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
    // 不等：看到相关根任务都结束就排进串行队列写切档；写不进去只可能是别处先切了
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
          // 预期失败：计时被取消后串行任务可能仍排上；别的错照抛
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
