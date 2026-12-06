// 预览入口的地址参数（只在 --preview --sample 的预览包里生效；正式构建的入口 ../entry.ts 不引用本文件，样例预览和样例数据同样处理）。
// 用途：无窗口的浏览器截图点不了东西，靠地址直接打开：?open=basis:<序号> 展开依据面板；?open=newtask 打开新任务表单；?intro=0 收起第一次打开的安全说明。
// 别的参数、写错的值一律忽略。
import type { Seq } from '@product/protocol';
import { SAFETY_INTRO_BASIS, SAFETY_INTRO_KEY } from '../safety/items.js';
import { NEW_TASK_OPEN } from '../app/NewTaskPane.js';
import { dismiss, withDraft, type LocalUiState } from '../store/local.js';

export const INTRO_SAFETY_KEY = SAFETY_INTRO_KEY;

export interface PreviewOpen {
  readonly basisSeq?: Seq;
  readonly newTask?: true;
  readonly hideIntro: boolean;
}

export function parsePreviewOpen(search: string): PreviewOpen {
  const params = new URLSearchParams(search);
  const hideIntro = params.get('intro') === '0';
  const what = params.get('open') ?? '';
  if (what === 'newtask') return { newTask: true, hideIntro };
  const match = /^basis:([1-9][0-9]*)$/.exec(what);
  return match?.[1] === undefined ? { hideIntro } : { basisSeq: Number(match[1]), hideIntro };
}

export function applyPreviewOpen(state: LocalUiState, open: PreviewOpen): LocalUiState {
  let next = state;
  if (open.hideIntro) next = dismiss(next, SAFETY_INTRO_KEY, SAFETY_INTRO_BASIS);
  if (open.basisSeq !== undefined) next = { ...next, basis: { kind: 'entry', seqs: [open.basisSeq] } };
  if (open.newTask === true) next = withDraft(next, NEW_TASK_OPEN, '1');
  return next;
}
