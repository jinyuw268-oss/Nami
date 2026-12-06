// settings.set（08 第 6.7 节）：键和取值已按 protocol 的 SETTINGS 校验过（不认识的键 422）。阶段 1 只做命令沙箱的四个键
// 写一条 settings.changed（产生者 gateway），当前值由它推算进 WorldState.settings；6.7 表里别的键是阶段 7 的，回 501 unsupported。
// 写进执行记录才回 applied：durable 的事件等 append 返回（01 第 6.5 节）。
import { SETTINGS, type CommandId, type EventDraft, type JsonValue, type Seq, type SettingKey } from '@product/protocol';
import { failure, jsonResponse, type ApiResponse } from './respond.js';

// TODO(P1-23-5) exec.allowLocalBinding 的平台条件（6.7：平台不支持按端口拒绝时不能打开）这里不查：阶段 1 只有 macOS，支持。
export const PHASE1_SETTING_KEYS: readonly SettingKey[] = Object.freeze(['exec.denyRead', 'exec.allowUnixSockets', 'exec.allowLocalBinding', 'exec.netAllowAll']);

function settingKey(key: JsonValue | undefined): key is SettingKey {
  return typeof key === 'string' && Object.hasOwn(SETTINGS, key);
}

/** 盖好 gateway 章的那一面执行记录（PluginContext.slot('journal')）。 */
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
