// 依据面板接 store（07 第 9.1 节）：在详情栏里打开，关掉回到原来的详情。要列哪些序号由 basisSeqs 从打开的对象和世界状态得到，
// 事件经 store.events 取（缓存在 store 里）；取的过程、分页、“原文”开关只是这个面板自己的临时状态，不进界面本地状态。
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

  // 要列的序号换了：回到第一页、收起原文，只取当前页要显示的（依据很多时按 50 条分页取）。
  const key = seqs === undefined ? '' : seqs.join(',');
  useEffect(() => { setShown(PAGE); setRawOpen(new Set()); }, [key]);
  useEffect(() => {
    if (seqs === undefined || seqs.length === 0) { setEvents(new Map()); setErrorText(undefined); return undefined; }
    let alive = true;
    setLoading(true);
    setErrorText(undefined);
    // void：取事件的预期失败（ApiError）在下面写进面板；其余是缺陷，让它成为未处理的拒绝。
    void store.events(seqs.slice(0, shown)).then((got) => {
      if (alive) setEvents(new Map(got.map((event) => [event.seq, event])));
    }, (error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      if (alive) setErrorText(describeError(error).text);
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // 依赖里用 key 代表 seqs 的内容，shown 决定取多少。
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
