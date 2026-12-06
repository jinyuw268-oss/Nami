// Status of a command on a control (07 Section 3.3): Order is in transit busy;the last failed error is written to text (see description)text/errors)...and several forms shared.
import type { LocalUiState } from '../store/local.js';
import { describeError } from '../text/errors.js';

export function controlStatus(local: LocalUiState, control: string): { busy: boolean; errorText?: string } {
  let busy = false;
  let errorText: string | undefined;
  for (const entry of Object.values(local.pending)) {
    if (entry.control !== control) continue;
    if (entry.error === undefined) busy = true;
    else errorText = describeError(entry.error).text;
  }
  return errorText === undefined ? { busy } : { busy, errorText };
}
