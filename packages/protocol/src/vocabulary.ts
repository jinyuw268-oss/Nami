// 审批与执行环境的三份取值表，集中在这一个文件：ActionCategory（05 第 3.3 节，36 个）、AppStrictness（05 第 10.2 节，4 个）、
// PermissionKind（06b 第 4.3 节，4 个）。事件数据、平台清单（platform/）、contracts 的判定接口都从这里取，不另抄一份。
import { named, oneOf, refine, string, type Schema } from './schema.js';

export const ACTION_CATEGORIES = [
  'collab', 'internal', 'self_permission', 'product_protected', 'fs_read', 'fs_write', 'fs_delete', 'discard_changes',
  'fs_outside', 'auto_exec_config', 'catastrophic', 'sandbox_escape', 'cmd', 'cmd_opaque', 'program_install', 'net_direct',
  'app_automation', 'secrets', 'system_config', 'site', 'download', 'download_program', 'browse', 'credential_entry', 'send', 'publish',
  'submit', 'payment', 'mcp_connect', 'mcp_read', 'mcp_write', 'plugin_tool', 'desktop_observe', 'desktop_input', 'desktop_app', 'unknown',
] as const;
export type ActionCategory = (typeof ACTION_CATEGORIES)[number];

const CATEGORY_SET: ReadonlySet<string> = new Set(ACTION_CATEGORIES);

// 36 项逐个列在问题里太长，只指出处。
export const actionCategory: Schema<ActionCategory> = named('ActionCategory', refine(
  string(), `05 第 3.3 节的 ${ACTION_CATEGORIES.length} 个类别之一`, (value: string): value is ActionCategory => CATEGORY_SET.has(value),
));

export const APP_STRICTNESS_LEVELS = ['never', 'every_action', 'outward', 'normal'] as const;
export type AppStrictness = (typeof APP_STRICTNESS_LEVELS)[number];
export const appStrictness: Schema<AppStrictness> = named('AppStrictness', oneOf(APP_STRICTNESS_LEVELS));

export const PERMISSION_KINDS = ['accessibility', 'screen_recording', 'post_events', 'input_monitoring'] as const;
export type PermissionKind = (typeof PERMISSION_KINDS)[number];
export const permissionKind: Schema<PermissionKind> = named('PermissionKind', oneOf(PERMISSION_KINDS));
