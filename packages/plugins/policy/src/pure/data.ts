// Data not related to the system in the determination (Section 3.5, 3.6, 4.3, 5.2, 12.4): slotting table, code of rules, keyword list, public suffix and shared hosting form, payment website.
// The determination function only checks these tables, and does not create a disassembly condition in the code (4.3); changes any of the forms are made RULES_VERSION It's written in every note.policy.decided.
import type { ActionCategory, ApprovalMode, RuleCode } from '@product/protocol';

export const RULES_VERSION = 'policy-rules/2026-11-12.1';

export type Cell = 'allow' | 'ask' | 'deny' | 'handover';
type Row = Readonly<Record<ApprovalMode, Cell>>;

const ALWAYS: Row = { read_only: 'allow', workspace_auto: 'allow', full_access: 'allow' };
const WRITE: Row = { read_only: 'deny', workspace_auto: 'allow', full_access: 'allow' };
const GUARDED: Row = { read_only: 'deny', workspace_auto: 'ask', full_access: 'allow' };
const ASK_UNLESS_FULL: Row = { read_only: 'ask', workspace_auto: 'ask', full_access: 'allow' };
const ASK: Row = { read_only: 'ask', workspace_auto: 'ask', full_access: 'ask' };
const HANDOVER: Row = { read_only: 'handover', workspace_auto: 'handover', full_access: 'handover' };
const NEVER: Row = { read_only: 'deny', workspace_auto: 'deny', full_access: 'deny' };

/** 4.3 Slotting table: Basic results for each category in the third tranche*/
export const MODE_TABLE: Readonly<Record<ActionCategory, Row>> = {
  collab: ALWAYS, internal: ALWAYS, fs_read: ALWAYS, browse: ALWAYS, desktop_observe: ALWAYS, mcp_read: ALWAYS, cmd: ALWAYS,
  fs_write: WRITE, desktop_input: WRITE, download: WRITE,
  fs_delete: GUARDED, discard_changes: GUARDED, fs_outside: GUARDED,
  site: ASK_UNLESS_FULL,
  program_install: GUARDED, download_program: GUARDED, net_direct: GUARDED,
  secrets: GUARDED, system_config: GUARDED,
  mcp_connect: ASK_UNLESS_FULL, mcp_write: GUARDED, plugin_tool: GUARDED,
  send: GUARDED, publish: GUARDED, submit: GUARDED,
  auto_exec_config: GUARDED, sandbox_escape: GUARDED,
  cmd_opaque: ASK_UNLESS_FULL, unknown: ASK_UNLESS_FULL,
  app_automation: GUARDED, credential_entry: GUARDED,
  desktop_app: ASK,
  self_permission: ASK_UNLESS_FULL,
  payment: HANDOVER,
  catastrophic: NEVER, product_protected: NEVER,
};

/** First, refuse, hand over to you the rule of the time record (note 4.1, column 4.3); only unsettled refusals are recorded separately mode.read_only. */
export const CATEGORY_RULE: Readonly<Record<ActionCategory, RuleCode>> = {
  collab: 'allow.base', internal: 'allow.base', fs_read: 'allow.base', browse: 'allow.base', desktop_observe: 'allow.base',
  mcp_read: 'allow.base', cmd: 'allow.base', fs_write: 'allow.base', desktop_input: 'allow.base', download: 'allow.base',
  fs_outside: 'C-40.1', fs_delete: 'C-40.2', discard_changes: 'C-40.2',
  site: 'C-40.3', program_install: 'C-40.3', download_program: 'C-40.3', net_direct: 'C-40.3',
  secrets: 'C-40.4', system_config: 'C-40.4', self_permission: 'C-40.4',
  mcp_connect: 'C-40.5', mcp_write: 'C-40.5', plugin_tool: 'C-40.5',
  send: 'C-40.6', publish: 'C-40.6', submit: 'C-40.6',
  auto_exec_config: 'design.auto_exec_config', sandbox_escape: 'design.sandbox_escape',
  cmd_opaque: 'design.opaque', unknown: 'design.opaque',
  app_automation: 'design.app_automation', credential_entry: 'design.credential_entry',
  desktop_app: 'C-44', payment: 'C-41.payment', catastrophic: 'C-41.catastrophic', product_protected: 'protected',
};

/** H1 Open it and let go of the external movement (2.5) that's still asked.*/
export const OUTWARD: ReadonlySet<ActionCategory> = new Set(['send', 'publish', 'submit']);

/** No "for all that" category (6.2, D-07). */
export const NO_ALWAYS: ReadonlySet<ActionCategory> = new Set(['secrets', 'system_config']);

/** Page button, external keyword of the control text (3.6, 10.3), to make the decision more severe.*/
export const OUTWARD_WORDS: readonly { readonly words: readonly string[]; readonly category: ActionCategory }[] = [
  { words: ['购买', 'buy', '支付', '付款', 'pay', 'checkout', '下单', 'place order', '订阅', 'subscribe'], category: 'payment' },
  { words: ['发送', 'send'], category: 'send' },
  { words: ['发布', 'publish', 'post'], category: 'publish' },
  { words: ['提交', 'submit', '上传', 'upload'], category: 'submit' },
  { words: ['删除', 'delete', '确认删除', '移到废纸篓'], category: 'fs_delete' },
  { words: ['不保存', "don't save", 'discard'], category: 'discard_changes' },
];

/** Payment website (3.6; incomplete not verified). 5*/
export const PAYMENT_HOSTS: readonly string[] = ['checkout.stripe.com', 'paypal.com', 'pay.weixin.qq.com', 'alipay.com'];

/** Public suffix and shared hosting (5.2; completeness not verified): These domains cannot be batched with "insulated sub-domains".*/
export const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'com.au', 'co.jp', 'com.br', 'com.hk', 'com.tw',
  'github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'appspot.com', 'cloudfront.net',
  'herokuapp.com', 'azurewebsites.net', 'firebaseapp.com', 'web.app', 'fly.dev', 'onrender.com',
]);

/** The extension of the "Program" after downloading (3.6).*/
export const PROGRAM_EXTENSIONS: readonly string[] = [
  '.exe', '.msi', '.dmg', '.pkg', '.app', '.deb', '.rpm', '.appimage', '.sh', '.bat', '.cmd', '.ps1', '.command', '.jar', '.iso', '.img',
];

/** shell Start File.gitconfig (3.4 superseding)system_config;places of the platform configuration are also systemConfigPaths Here.*/
export const SHELL_CONFIG_NAMES: ReadonlySet<string> = new Set([
  '.bashrc', '.bash_profile', '.bash_login', '.profile', '.zshrc', '.zshenv', '.zprofile', '.zlogin', '.gitconfig',
]);

/** Keylist for Inline Code (3.5 Step 4).*/
export const INLINE_KEYWORDS: readonly { readonly words: readonly string[]; readonly category: ActionCategory }[] = [
  { words: ['os.remove', 'os.unlink', 'os.rmdir', 'shutil.rmtree', 'rmSync', 'unlinkSync', 'rmdirSync', 'fs.rm(', 'fs.unlink(', 'FileUtils.rm'], category: 'fs_delete' },
  { words: ['requests.post', 'requests.put', 'requests.patch', 'requests.delete', 'httpx.post', 'httpx.put', 'axios.post', 'axios.put', "method: 'POST'", 'method:"POST"'], category: 'submit' },
  { words: ['eval(', 'exec(', 'os.system', 'subprocess', 'child_process', 'execSync', 'base64'], category: 'cmd_opaque' },
];

/** Interpreters with inline codes and their options for code-connecting (3.5 Step 4).*/
export const INTERPRETERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['python', new Set(['-c'])], ['python3', new Set(['-c'])], ['node', new Set(['-e', '--eval', '-p', '--print'])],
  ['ruby', new Set(['-e'])], ['perl', new Set(['-e', '-E'])], ['deno', new Set(['eval'])], ['bun', new Set(['-e', '--eval'])],
]);
