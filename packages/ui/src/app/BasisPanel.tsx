// 依据面板（07 第 9.1 节）：画面上的每个说法，都能点开看它依据的执行记录里的哪几条事件。纯展示：事件由使用方取好传进来。
// 每条事件：序号、服务器时间（到毫秒）、事件的中文名、发起者（你、系统、Agent 的名字）、来源性质（中文）、“原文”开关（信封的 JSON，纯文本，不可见字符转义）。
// 摘要行不露英文的事件类型（approval.requested）和模块名（policy）：那些只在“原文”里。事件类型的中文名取 protocol 的 EVENT_TYPE_LABELS（01 第 3 节）
// 名称表里没有的类型（来自更新的服务）写“未命名的事件”，不编名字，类型标识在原文里。
// 没做：按类型挑关键数据、“会因什么离开这个状态”、往前看因果链、在对话视图中定位。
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

/** 事件类型的中文名；表里没有就是 undefined。 */
export function eventTypeLabel(type: string): string | undefined {
  const labels: Readonly<Record<string, string | undefined>> = EVENT_TYPE_LABELS;
  return labels[type];
}

/** 发起者的中文写法：你、系统、Agent 的名字；设备、模块、定时任务和插件的标识不在摘要行里，只在原文里。 */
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
  /** “画面显示「…」”里的那段系统写的字；不知道就不写这一半。 */
  readonly label?: string;
  readonly seqs: readonly Seq[];
  /** 已取到的事件（可以只有一部分）。 */
  readonly events: ReadonlyMap<Seq, EventEnvelope>;
  readonly loading: boolean;
  readonly errorText?: string;
  /** 这一类依据还没接。 */
  readonly unwired?: boolean;
  /** 断开时：画面停在的序号。 */
  readonly disconnectedAt?: Seq;
  readonly formatTime: (at: EpochMs) => string;
  /** Agent 的名字（世界状态里有的）；没有就写“Agent”。 */
  readonly agentName?: (agentId: string) => ReactNode;
  /** 已显示几条（按 50 条分页）。 */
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
