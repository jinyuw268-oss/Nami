// settings.set (08 Section 6.7): Keys and values have been pressed protocol It's...SETTINGS Phase 1. Only four keys to the command sandbox.
// Write one.settings.changed (Producer gateway) The current value is extrapolated from it WorldState.settings; 6.7 The other keys in the table are in Stage 7, go back 501 unsupported.
// Write in the execution record and return.applied: durable Events etc.append returns (Section 6.5.
import { SETTINGS, type CommandId, type EventDraft, type JsonValue, type Seq, type SettingKey } from '@product/protocol';
import { failure, jsonResponse, type ApiResponse } from './respond.js';

// TODO (P1-23-5) exec.allowLocalBinding The platform condition (6.7: Platform cannot open if it does not support refusal by port) is not checked: Stage 1 macOS- Yes, yes.
export const PHASE1_SETTING_KEYS: readonly SettingKey[] = Object.freeze(['exec.denyRead', 'exec.allowUnixSockets', 'exec.allowLocalBinding', 'exec.netAllowAll']);

function settingKey(key: JsonValue | undefined): key is SettingKey {
  return typeof key === 'string' && Object.hasOwn(SETTINGS, key);
}

/** Cover it up.gateway The chapter's implementation record.PluginContext.slot ('journal')). */
export interface SettingsJournal {
  append(drafts: EventDraft[]): Promise<readonly { readonly seq: Seq }[]>;
}

export class SettingsWriter {
  readonly #journal: SettingsJournal;

  constructor(journal: SettingsJournal) {
    this.#journal = journal;
  }

  async set(params: Readonly<Record<string, JsonValue>>, commandId: CommandId): Promise<ApiResponse> {
    const key = params['key'];
    const value = params['value'];
    if (!settingKey(key) || value === undefined) throw new Error('settings.set 的参数已按 SettingsSetParams 校验过');
    if (!PHASE1_SETTING_KEYS.includes(key)) return failure('unsupported', '这个设置这一版还不能改');
    const draft: EventDraft<'settings.changed'> = { type: 'settings.changed', provenance: 'observed', actor: { kind: 'user', commandId }, scope: {}, data: { key, value } };
    const [written] = await this.#journal.append([draft]);
    if (written === undefined) throw new Error('执行记录没有返回写下的 settings.changed');
    return jsonResponse(200, { commandId, status: 'applied', seq: written.seq, events: [written.seq] });
  }
}
