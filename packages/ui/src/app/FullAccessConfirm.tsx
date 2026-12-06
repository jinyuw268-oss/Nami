// 切到“完全放开”的确认框（07 第 8.3 节）：本产品自己的框，在窗口里确认，不经系统对话框，没有等待态。
// 结构和文字已定，样式先给你看了再定（见 app.css 里 c-modal 一段，数值暂定）。
// 取消是默认（初始焦点在“取消”）；点取消、按 Esc、点框外都只调 onCancel，不发命令；点“开启完全放开”才调 onConfirm，
// 由调用方发 policy.setMode（{ mode: 'full_access' }）并按 3.3 显示“提交中”。排队数 n、开着的定时数 k 由调用方在打开那一刻从世界状态取。
import { TEST_IDS } from '../text/testIds.js';
import { TEXTS } from '../text/texts.js';

export interface FullAccessConfirmProps {
  /** 打开确认框那一刻排队等批的请求数。 */
  readonly queued: number;
  /** 打开确认框那一刻启用的定时任务数。 */
  readonly schedules: number;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** 按键对应的动作：只有 Esc 取消。 */
export function confirmKeyAction(key: string): 'cancel' | undefined {
  return key === 'Escape' ? 'cancel' : undefined;
}

/** 点到的是不是背景本身（框里面的点击不算）。 */
export function isBackdropClick(target: unknown, backdrop: unknown): boolean {
  return target === backdrop;
}

function count(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 0) throw new RangeError(`${name}要是非负整数，实际是 ${value}`);
  return value;
}

export function FullAccessConfirm(props: FullAccessConfirmProps) {
  const queued = count('排队的请求数', props.queued);
  const schedules = count('开着的定时任务数', props.schedules);
  return (
    <div className="c-modal" onClick={(event) => { if (isBackdropClick(event.target, event.currentTarget)) props.onCancel(); }}
      onKeyDown={(event) => { if (confirmKeyAction(event.key) === 'cancel') props.onCancel(); }}>
      <div className="c-modal__box" role="dialog" aria-modal="true" aria-labelledby="full-access-title">
        <h2 id="full-access-title" className="c-modal__title">{TEXTS.fullAccessTitle}</h2>
        <p>{TEXTS.fullAccessWhat}</p>
        <p>{TEXTS.fullAccessStill}</p>
        <p>{TEXTS.fullAccessQueued(queued)}</p>
        {schedules > 0 ? <p>{TEXTS.fullAccessSchedules(schedules)}</p> : null}
        <div className="c-modal__actions">
          <button type="button" autoFocus data-test={TEST_IDS.fullAccessCancel} onClick={props.onCancel}>{TEXTS.cancel}</button>
          <button type="button" data-test={TEST_IDS.fullAccessConfirm} onClick={props.onConfirm}>{TEXTS.fullAccessConfirm}</button>
        </div>
      </div>
    </div>
  );
}
