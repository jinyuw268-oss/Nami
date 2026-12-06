// Select a task folder (07 Section 5.4): Point "Select..." in the desktop window dialog.pickFolder, the folder selection box for the shell popup system;
// paths Yes null You canceled; back on your own 409 dialog_unavailable I can only fill the path with my hands.
// "Order registration" for the undisturbed container: it does not cause an event, it has no serial number to wait, and only gives the input box that calls it.
import { ApiError, type ApiClient } from '@product/client';
import { describeError } from '../text/errors.js';

export type PickFolderOutcome =
  | { kind: 'picked'; paths: string[] }
  | { kind: 'cancelled' }
  /** manual Yes true: Interfaces fill text frames with paths, recently used in the next column (as is currently the case for all failures).*/
  | { kind: 'failed'; text: string; manual: boolean };

export async function pickFolder(client: Pick<ApiClient, 'command'>, purpose: string, multiple?: boolean): Promise<PickFolderOutcome> {
  try {
    const result = await client.command('dialog.pickFolder', multiple === undefined ? { purpose } : { purpose, multiple });
    const picked = result.data;
    if (picked === undefined) return { kind: 'failed', text: describeError(new ApiError({ code: 'bad_response', status: 200, message: '缺 data', retryable: false })).text, manual: true };
    return picked.paths === null ? { kind: 'cancelled' } : { kind: 'picked', paths: [...picked.paths] };
  } catch (error) {
    // Expected failure: interface error (409 no selection box, grid break, etc.) translated to text; other anomalies are defects, as they are.
    if (error instanceof ApiError) return { kind: 'failed', text: describeError(error).text, manual: true };
    throw error;
  }
}
