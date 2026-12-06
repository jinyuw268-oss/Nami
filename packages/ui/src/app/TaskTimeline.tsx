// The time line of the task view (07 Section 6.4). The shape of the bar distinguishes between the solid, empty and error, without seeing.
import type { EventEnvelope } from '@product/protocol';
import { useStore } from '../store/react.js';
import { taskTimeline } from '../store/select/timeline.js';
import { TEST_IDS } from '../text/testIds.js';

export function TaskTimeline({ events, now }: { readonly events: readonly EventEnvelope[]; readonly now: number }) {
  const store = useStore();
  const rows = taskTimeline(events, now);
  if (rows.length === 0) return null;
  return (
    <div data-test={TEST_IDS.taskTimeline}>
      {rows.map((row) => (
        <div key={row.agentId} data-test={TEST_IDS.taskTimelineRow} data-agent={row.agentId}>
          {row.marks.map((mark) => (
            <button key={`${mark.seq}:${mark.kind}:${mark.start}`} type="button" className={`c-timeline__mark c-timeline__mark--${mark.shape}`}
              data-test={TEST_IDS.taskTimelineMark} data-kind={mark.kind} data-shape={mark.shape} data-seq={mark.seq}
              onClick={() => { store.local((local) => ({ ...local, basis: { kind: 'entry', seqs: [mark.seq] } })); }}>
              {mark.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
