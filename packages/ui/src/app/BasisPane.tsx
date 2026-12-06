// Based on Panel store (07 Section 9.1): Open in the detail column, turn it off and return to the original details.basisSeqs From the object and the state of the world,
// Event history store.events Remove (slow presence)store; the extraction process, page break, the original switch is the panel's own temporary state, not the local state of the interface.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '@product/client';
import type { AgentId, EpochMs, EventEnvelope, Seq } from '@product/protocol';
import { useStore, useStoreSelector } from '../store/react.js';
import { basisSeqs } from '../store/select/basis.js';
import { isWorldState } from '../store/select/approvals.js';
import { describeError } from '../text/errors.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { BasisPanel, PAGE } from './BasisPanel.js';

export function BasisPane({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const store = useStore();
  const target = useStoreSelector((snapshot) => snapshot.local.basis);
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const connection = useStoreSelector((snapshot) => snapshot.connection);
  const headSeq = useStoreSelector((snapshot) => snapshot.headSeq);
  const seqs = useMemo(() => (target === null || world === undefined ? undefined : basisSeqs(target, world)), [target, world]);
  const [events, setEvents] = useState<ReadonlyMap<Seq, EventEnvelope>>(new Map());
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState(PAGE);
  const [rawOpen, setRawOpen] = useState<ReadonlySet<Seq>>(new Set());

  // The number of the row changed: go back to page 1, close the original and only take what is shown on the current page (based on 50 pages in many cases).
  const key = seqs === undefined ? '' : seqs.join(',');
  useEffect(() => { setShown(PAGE); setRawOpen(new Set()); }, [key]);
  useEffect(() => {
    if (seqs === undefined || seqs.length === 0) { setEvents(new Map()); setErrorText(undefined); return undefined; }
    let alive = true;
    setLoading(true);
    setErrorText(undefined);
    // void: the expected failure to take the event (ApiError) Write the panel down below; the rest is defective, making it an unprocessed rejection.
    void store.events(seqs.slice(0, shown)).then((got) => {
      if (alive) setEvents(new Map(got.map((event) => [event.seq, event])));
    }, (error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      if (alive) setErrorText(describeError(error).text);
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // Inline with dependency key Representative seqs The content, shown I'm gonna take it.
  }, [store, key, shown]);

  if (target === null) return null;
  const agentName = (agentId: string): ReactNode => {
    const name = world?.agents[agentId as AgentId]?.spec.value.name;
    return name === undefined ? undefined : typeof name === 'string' ? name : <ModelTextView text={name} variant="inline" />;
  };
  return (
    <BasisPanel seqs={seqs ?? []} events={events} loading={loading} formatTime={formatTime} shown={shown} rawOpen={rawOpen} agentName={agentName}
      {...(seqs === undefined ? { unwired: true } : {})} {...(errorText === undefined ? {} : { errorText })}
      {...(connection.kind === 'disconnected' ? { disconnectedAt: headSeq } : {})}
      onToggleRaw={(seq) => { setRawOpen((current) => { const next = new Set(current); if (!next.delete(seq)) next.add(seq); return next; }); }}
      onMore={() => { setShown((current) => current + PAGE); }}
      onClose={() => { store.local((local) => ({ ...local, basis: null })); }} />
  );
}
