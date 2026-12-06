// Three value sheets for the approval and implementation of the environment were centralized in this document: ActionCategory (05 Section 3.3, 36), AppStrictness (05 Section 10.2, 4),
// PermissionKind (06b Section 4.3, 4. Incident data, Platform list (platform/), contracts All the decision interfaces are taken from here, without copying.
import { named, oneOf, refine, string, type Schema } from './schema.js';

export const ACTION_CATEGORIES = [
  'collab', 'internal', 'self_permission', 'product_protected', 'fs_read', 'fs_write', 'fs_delete', 'discard_changes',
  'fs_outside', 'auto_exec_config', 'catastrophic', 'sandbox_escape', 'cmd', 'cmd_opaque', 'program_install', 'net_direct',
  'app_automation', 'secrets', 'system_config', 'site', 'download', 'download_program', 'browse', 'credential_entry', 'send', 'publish',
  'submit', 'payment', 'mcp_connect', 'mcp_read', 'mcp_write', 'plugin_tool', 'desktop_observe', 'desktop_input', 'desktop_app', 'unknown',
] as const;
export type ActionCategory = (typeof ACTION_CATEGORIES)[number];

const CATEGORY_SET: ReadonlySet<string> = new Set(ACTION_CATEGORIES);

// 36 Items are listed in question by issue for too long, with only pointers.
export const actionCategory: Schema<ActionCategory> = named('ActionCategory', refine(
  string(), `05 第 3.3 节的 ${ACTION_CATEGORIES.length} 个类别之一`, (value: string): value is ActionCategory => CATEGORY_SET.has(value),
));

export const APP_STRICTNESS_LEVELS = ['never', 'every_action', 'outward', 'normal'] as const;
export type AppStrictness = (typeof APP_STRICTNESS_LEVELS)[number];
export const appStrictness: Schema<AppStrictness> = named('AppStrictness', oneOf(APP_STRICTNESS_LEVELS));

export const PERMISSION_KINDS = ['accessibility', 'screen_recording', 'post_events', 'input_monitoring'] as const;
export type PermissionKind = (typeof PERMISSION_KINDS)[number];
export const permissionKind: Schema<PermissionKind> = named('PermissionKind', oneOf(PERMISSION_KINDS));
