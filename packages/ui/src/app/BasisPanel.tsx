// Based on panel (07 Section 9.1): Every statement on the screen can be seen which events it uses in its execution record. Pure display: the event is captured by the user.
// Every event: serial number, server time (ms), event name in Chinese, sponsor (you, system, Agent The name of the original, source nature, "original" switch.JSON, plain text, invisible character conversion)
// Type of event not available in English in summary line (approval.requested) and module name (policy: Those are only in the original. The event type is in Chinese.protocol It's...EVENT_TYPE_LABELS (01 Section 3)
// The type that doesn't appear in the name list (from the updated service) says "unnamed event", without a name, with a type identifier in the original.
// Nothing: Pick key data by type, "What's going to get out of this state," look forward to the causal chain, position in the conversation view.
import type { ReactNode } from 'react';
import { EVENT_TYPE_LABELS, type ActorRef, type EpochMs, type EventEnvelope, type Provenance, type Seq } from '@product/protocol';
import { escapeInvisible } from '../text/escape.js';
import { TEST_IDS } from '../text/testIds.js';

export const PAGE = 50;

export const BASIS_TEXTS = Object.freeze({
  title: '依据',
  close: '关闭',
  intro: (label: string | undefined, n: number): string =>
    `${label === undefined ? '' : `画面显示「${label}」，`}依据执行记录里下面这 ${n} 条事件。没有事件，就不会有这个画面。`,
  empty: '没有找到这些事件（可能已按保存策略清理）。',
  loading: '正在取事件…',
  unwired: '这一类依据还没接。',
  disconnected: (headSeq: Seq): string => `已断开：画面停在序号 ${headSeq}，依据只到这里`,
  unnamed: '未命名的事件',
  raw: '原文',
  hideRaw: '收起原文',
  more: (rest: number): string => `再显示 ${rest} 条`,
  failed: (text: string): string => `取事件没有成功：${text}`,
});

const PROVENANCE: Readonly<Record<Provenance, string>> = { observed: '系统观察', model: '模型自述', external: '外部报告' };

/** Chinese name for event type; not on the list undefined. */
export function eventTypeLabel(type: string): string | undefined {
  const labels: Readonly<Record<string, string | undefined>> = EVENT_TYPE_LABELS;
  return labels[type];
}

/** The founder of the project in Chinese: You, the system, Agent the name of the item; the device, the module, the time job and the plugin identification are not in the summary line, but only in the original language.*/
export function actorText(actor: ActorRef, agentName?: (agentId: string) => ReactNode): ReactNode {
  switch (actor.kind) {
    case 'user': return '你';
    case 'agent': return agentName?.(actor.agentId) ?? 'Agent';
    case 'system': return '系统';
    case 'schedule': return '定时任务';
    case 'plugin': return '插件';
    case 'external': return '外部程序';
  }
}

export interface BasisPanelProps {
  /** The part of the system in "the image" says, "I don't know, not this half."*/
  readonly label?: string;
  readonly seqs: readonly Seq[];
  /** Events retrieved (possibly only part of the event).*/
  readonly events: ReadonlyMap<Seq, EventEnvelope>;
  readonly loading: boolean;
  readonly errorText?: string;
  /** That kind of basis is not yet taken.*/
  readonly unwired?: boolean;
  /** Disconnect: The image is stopped by the serial number.*/
  readonly disconnectedAt?: Seq;
  readonly formatTime: (at: EpochMs) => string;
  /** Agent"and write it without it."Agent". */
  readonly agentName?: (agentId: string) => ReactNode;
  /** Showed several (50 pages).*/
  readonly shown: number;
  readonly rawOpen: ReadonlySet<Seq>;
  readonly onToggleRaw: (seq: Seq) => void;
  readonly onMore: () => void;
  readonly onClose: () => void;
}

const stamp = (at: EpochMs, formatTime: (at: EpochMs) => string): string => `${formatTime(at)}.${String(at % 1000).padStart(3, '0')}`;

function typeName(type: string) {
  return <span className="c-basis__type">{eventTypeLabel(type) ?? BASIS_TEXTS.unnamed}</span>;
}

export function BasisPanel(props: BasisPanelProps) {
  const T = BASIS_TEXTS;
  const visible = props.seqs.slice(0, props.shown);
  const rest = props.seqs.length - visible.length;
  return (
    <section className="c-basis" data-test={TEST_IDS.basisPanel}>
      <header className="c-basis__head">
        <h3>{T.title}</h3>
        <button type="button" data-test={TEST_IDS.basisClose} onClick={props.onClose}>{T.close}</button>
      </header>
      {props.disconnectedAt === undefined ? null : <p className="c-basis__disconnected">{T.disconnected(props.disconnectedAt)}</p>}
      {props.unwired === true ? <p>{T.unwired}</p> : (
        <>
          <p className="c-basis__intro">{T.intro(props.label, props.seqs.length)}</p>
          {props.errorText === undefined ? null : <p className="c-basis__error" role="alert">{T.failed(props.errorText)}</p>}
          {props.loading ? <p>{T.loading}</p> : null}
          {!props.loading && props.errorText === undefined && props.events.size === 0 && props.seqs.length > 0 ? <p>{T.empty}</p> : null}
          <ol className="c-basis__list">
            {visible.map((seq) => {
              const event = props.events.get(seq);
              if (event === undefined) return null;
              const open = props.rawOpen.has(seq);
              return (
                <li key={seq} className="c-basis__event" data-test={TEST_IDS.basisEvent}>
                  <div className="c-basis__line">
                    <b>#{seq}</b> <time>{stamp(event.ts, props.formatTime)}</time> {typeName(event.type)}
                  </div>
                  <div className="c-basis__meta">{actorText(event.actor, props.agentName)} · {PROVENANCE[event.provenance]}</div>
                  <button type="button" onClick={() => { props.onToggleRaw(seq); }}>{open ? T.hideRaw : T.raw}</button>
                  {open ? <pre className="c-basis__raw">{escapeInvisible(JSON.stringify(event, null, 2))}</pre> : null}
                </li>
              );
            })}
          </ol>
          {rest > 0 ? <button type="button" data-test={TEST_IDS.basisMore} onClick={props.onMore}>{T.more(rest)}</button> : null}
        </>
      )}
    </section>
  );
}
