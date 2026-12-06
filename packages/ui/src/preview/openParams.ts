// Preview of the address parameters of the entry (only --)preview --sample. /entry.ts The sample preview and sample data are processed in the same way as in the case of this document.
// Purpose: No window-free browser screenshots do not point anything, are they directly open by address:?open=basis:(a) <Serial > Expands on the panel; open=newtask Open new task forms; intro= 0 for first-opened security note.
// Other parameters, misspelled values are ignored.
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
