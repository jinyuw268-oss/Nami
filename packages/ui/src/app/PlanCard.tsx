// Programme card (07 sect. 5.3): Revision of differences, change of line for supervisor, preview of privileges.
// Preview by state container press retrieving; here only the results have been drawn, loading 404,409 never drew a round.
import { useEffect } from 'react';
import type { EpochMs, TextField } from '@product/protocol';
import type { PlanState, PlanStatus } from '@product/projection';
import { useStore, useStoreSelector } from '../store/react.js';
import type { LeadRevisionNote, PlanItemDiff } from '../store/select/planCard.js';
import { planStatusText } from '../store/select/planCard.js';
import type { ClippedField } from '../text/plan.js';
import { PLAN_TEXTS as T } from '../text/plan.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { TEST_IDS } from '../text/testIds.js';

export interface PlanPreviewView {
  readonly kind: 'loading' | 'ready' | 'absent' | 'waiting';
  readonly clipped?: readonly { readonly itemId: string; readonly fields: readonly ClippedField[] }[];
  readonly sites?: readonly string[];
}

function Text({ value }: { readonly value: TextField }) {
  return typeof value === 'string' ? <>{value}</> : <ModelTextView text={value} variant="inline" />;
}

export function PlanCard({ revision, status, leadRevisions, formatTime, rows, notes, preview }: {
  readonly revision: number; readonly status: PlanStatus; readonly leadRevisions: number;
  readonly formatTime: (at: EpochMs) => string; readonly rows: readonly PlanItemDiff[];
  readonly notes: readonly LeadRevisionNote[]; readonly preview: PlanPreviewView;
}) {
  const ready = preview.kind === 'ready' ? preview : undefined;
  return (
    <section className="c-plan" data-test={TEST_IDS.planCard} data-preview={preview.kind}>
      <h3 data-test={TEST_IDS.planTitle}>{T.title(revision, planStatusText(status, leadRevisions))}</h3>
      <ul className="c-plan__items">
        {rows.map((row) => (
          <li key={row.itemId} className="c-plan__item" data-test={TEST_IDS.planItem} data-item={row.itemId} data-diff={row.mark}>
            <Text value={row.title} />
            {row.fields.map((field) => <span key={field} className="c-plan__field" data-field={field} data-changed="">{T.field[field] ?? field}</span>)}
          </li>
        ))}
        <li className="c-plan__item c-plan__meta">{T.summary}</li>
      </ul>
      {notes.map((note) => (
        <p key={note.revision} data-test={TEST_IDS.planLead}>
          {T.lead(note.revision, formatTime(note.at), note.added, note.removed, note.changed)}
          {note.reason === undefined ? null : <span data-test={TEST_IDS.planReason}>{typeof note.reason === 'string' ? note.reason : <ModelTextView text={note.reason} variant="inline" />}</span>}
        </p>
      ))}
      {ready === undefined ? null : (
        <div data-test={TEST_IDS.planPreview}>
          {(ready.clipped ?? []).length === 0 ? null : <p>{T.clipped(ready.clipped ?? [])}</p>}
          {(ready.sites ?? []).length === 0 ? null : <p>{T.sites(ready.sites ?? [])}</p>}
        </div>
      )}
    </section>
  );
}

/** The card that was opened in the mission view: hang on and take the revision number back; unload it and stop.*/
export function PlanCardConnected({ plan, formatTime }: { readonly plan: PlanState; readonly formatTime: (at: EpochMs) => string }) {
  const store = useStore();
  const slot = useStoreSelector((snapshot) => snapshot.planCard);
  const revision = plan.latest.value.revision;
  useEffect(() => {
    store.watchPlan({ planId: plan.planId, revision });
    return () => { store.watchPlan(null); };
  }, [store, plan.planId, revision]);
  const matched = slot.watch?.planId === plan.planId && slot.watch.revision === revision;
  const preview: PlanPreviewView = matched && slot.preview === 'ready'
    ? { kind: 'ready', clipped: slot.clipped, sites: slot.sites }
    : { kind: matched && slot.preview !== 'idle' ? slot.preview : 'loading' };
  const rows = matched ? slot.diffs : [];
  const notes = matched ? slot.notes : [];
  return <PlanCard revision={revision} status={plan.status.value} leadRevisions={plan.leadRevisions} formatTime={formatTime} rows={rows} notes={notes} preview={preview} />;
}
