// Three extract tables: a separate check from the document, not from the code, or a wrong copy or a changed document.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ACTION_CATEGORIES, APP_STRICTNESS_LEVELS, PERMISSION_KINDS, actionCategory, appStrictness, oneOf, permissionKind,
} from '../src/index.js';

// 05 Section 3.3 ActionCategory Type blocks, in order of appearance.
const CATEGORIES_05 = [
  'collab', 'internal', 'self_permission', 'product_protected', 'fs_read', 'fs_write', 'fs_delete',
  'discard_changes', 'fs_outside', 'auto_exec_config', 'catastrophic', 'sandbox_escape', 'cmd', 'cmd_opaque',
  'program_install', 'net_direct', 'app_automation', 'secrets', 'system_config', 'site', 'download', 'download_program', 'browse',
  'credential_entry', 'send', 'publish', 'submit', 'payment', 'mcp_connect', 'mcp_read', 'mcp_write', 'plugin_tool',
  'desktop_observe', 'desktop_input', 'desktop_app', 'unknown',
];
// 05 Section 10.2 AppStrictness; 06b Section 4.3 PermissionKind.
const STRICTNESS_05 = ['never', 'every_action', 'outward', 'normal'];
const PERMISSIONS_06B = ['accessibility', 'screen_recording', 'post_events', 'input_monitoring'];

test('[CR-03] ActionCategory：05 第 3.3 节的 36 个类别逐个都认，顺序照文档，不多不少', () => {
  assert.equal(CATEGORIES_05.length, 36);
  assert.deepEqual([...ACTION_CATEGORIES], CATEGORIES_05);
  for (const removed of ['fs_read_sensitive', 'process_kill', 'protected_path']) assert.equal(actionCategory.check(removed).ok, false, removed);
  for (const category of CATEGORIES_05) assert.deepEqual(actionCategory.check(category), { ok: true, value: category });
});

test('[CR-03] ActionCategory：不认识的、大小写不对的、不是字符串的都不合格，问题只指出处、不复述取值', () => {
  for (const bad of ['fs_Read', 'fs-read', '', 'delete', 3, null]) assert.equal(actionCategory.check(bad).ok, false, String(bad));
  const result = actionCategory.check('nope', 'category');
  assert.equal(result.ok, false);
  if (!result.ok) assert.deepEqual(result.issues.map((issue) => issue.path), ['category']);
});

test('[CR-03] AppStrictness、PermissionKind：照 05 第 10.2 节、06b 第 4.3 节，取值都认，别的不认', () => {
  assert.deepEqual([...APP_STRICTNESS_LEVELS], STRICTNESS_05);
  assert.deepEqual([...PERMISSION_KINDS], PERMISSIONS_06B);
  for (const level of STRICTNESS_05) assert.equal(appStrictness.check(level).ok, true, level);
  for (const kind of PERMISSIONS_06B) assert.equal(permissionKind.check(kind).ok, true, kind);
  assert.equal(appStrictness.check('always').ok, false);
  assert.equal(appStrictness.check('full_access_only').ok, false);
  assert.equal(permissionKind.check('camera').ok, false);
});

test('[CR-03] oneOf：固定几个字符串之一，合格的原样返回，不合格的问题列出全部取值', () => {
  const side = oneOf(['left', 'right']);
  assert.deepEqual(side.check('left'), { ok: true, value: 'left' });
  assert.deepEqual(side.check('up', 'side'), { ok: false, issues: [{ path: 'side', message: '应为 "left"、"right" 之一，实际是字符串' }] });
});
