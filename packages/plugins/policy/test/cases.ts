// decide.cases.json 的读法（05 第 14 节）：每个用例是 PolicyView 的任意子集加 input、expect，没写的取 decide.defaults.json。
// 读的时候逐个字段对着 protocol 的校验走一遍，免得用例数据的取值又跟 protocol 漂开（A6 报的 sandboxed、descriptionHash）。
// PageSignals 在 contracts，没有校验，这里照它的字段写一份。
import { readFileSync } from 'node:fs';
import type { PolicyInput, PolicyView } from '@product/contracts';
import {
  actionCategory, actorRef, approvalMode, approvalRequest, array, boolean, classifiedAction, declaredEffect, epochMs, grant,
  id, integer, json, literal, object, oneOf, optional, parseJson, permissionCeiling, policyDecision, policyPlatformData, policySettings, record,
  ruleCode, sandboxDeniedData, seqRef, sha256Hex, string, toolCallFacts, trustLevel, union,
  type ActionCategory, type Grant, type PolicyDecision, type RuleCode, type Schema, type SchemaIssue,
} from '@product/protocol';

export interface DecideCase { readonly view: PolicyView; readonly input: PolicyInput; readonly expect: { decision: PolicyDecision; rule: RuleCode; category: ActionCategory } }

const nonEmpty = string({ minLength: 1 });
const tracked = <T>(value: Schema<T>) => object({ value, since: epochMs, basis: array(seqRef) });
const STATE_KEYS: ReadonlySet<string> = new Set(['createdSeq', 'createdBy', 'status', 'uses', 'lastUsedSeq']);
const grantStateFields = object({
  createdSeq: seqRef, createdBy: actorRef, status: tracked(oneOf(['active', 'revoked'])), uses: integer({ min: 0 }), lastUsedSeq: optional(seqRef),
});

// GrantState = Grant 加推算出的几项（05 第 13.1 节）：两半各按自己的校验走
const grantState: Schema<Grant> = {
  name: 'GrantState',
  shape: { kind: 'json' },
  check(value, at = '') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, issues: [{ path: at, message: '期望对象' }] };
    const entries = Object.entries(value);
    const own = grant.check(Object.fromEntries(entries.filter(([k]) => !STATE_KEYS.has(k))), at);
    const derived = grantStateFields.check(Object.fromEntries(entries.filter(([k]) => STATE_KEYS.has(k))), at);
    const issues: SchemaIssue[] = [...(own.ok ? [] : own.issues), ...(derived.ok ? [] : derived.issues)];
    return own.ok && derived.ok ? { ok: true, value: own.value } : { ok: false, issues };
  },
};

const pageSignals = object({
  pageUrl: nonEmpty, pageHost: nonEmpty,
  target: optional(object({ role: string(), name: string(), tag: string(), inputType: optional(string()), isSubmit: boolean(), buttonText: optional(string()) })),
  form: optional(object({ method: oneOf(['get', 'post', 'dialog']), action: string() })),
  frame: optional(object({ crossOrigin: boolean(), origin: string() })),
  hasPasswordField: boolean(), payment: object({ cardFields: boolean() }),
});
const callFields = { tool: nonEmpty, baseCategory: actionCategory, facts: toolCallFacts, declaredEffect: optional(declaredEffect), argsHash: sha256Hex };

const policyInput: Schema<PolicyInput> = object({
  agentId: id('agt'), rootTaskId: id('tsk'), assignmentId: optional(id('asg')),
  subject: union(
    object({ kind: literal('tool_call'), toolCallId: id('tcl'), providerTrust: trustLevel, ...callFields, retryOf: optional(id('tcl')) }),
    object({
      kind: literal('dispatch'), toolCallId: id('tcl'),
      signals: union(object({ layer: literal('browser'), page: pageSignals })),
      call: object(callFields), preActions: array(classifiedAction),
    }),
    object({
      kind: literal('interception'),
      record: union(object({ kind: literal('sandbox'), seq: seqRef, denial: sandboxDeniedData })),
      call: optional(object({ tool: nonEmpty, facts: toolCallFacts, argsHash: sha256Hex })),
    }),
    object({ kind: literal('mcp_connect'), serverId: id('mcp'), configHash: sha256Hex, summary: string() }),
  ),
});

const viewFields = {
  workspace: nonEmpty, scratch: nonEmpty, ceiling: permissionCeiling,
  grants: array(grantState), onceApprovals: array(object({ approvalId: id('apr'), request: approvalRequest })),
  productEndpoints: array(object({ host: nonEmpty, port: integer({ min: 0, max: 65535 }) })), netAllowAll: boolean(),
  platform: policyPlatformData, settings: policySettings,
  machine: object({
    home: nonEmpty, dataDir: nonEmpty, appRoot: nonEmpty, systemWriteProtected: array(nonEmpty), tempWritable: array(nonEmpty), selfAppIds: array(nonEmpty),
  }),
};
const defaultsSchema = object(viewFields);
const caseSchema = object({
  mode: approvalMode,
  workspace: optional(viewFields.workspace), scratch: optional(viewFields.scratch), ceiling: optional(viewFields.ceiling),
  grants: optional(viewFields.grants), onceApprovals: optional(viewFields.onceApprovals), productEndpoints: optional(viewFields.productEndpoints),
  netAllowAll: optional(viewFields.netAllowAll), platform: optional(viewFields.platform), settings: optional(viewFields.settings),
  machine: optional(viewFields.machine),
  input: policyInput,
  expect: object({ decision: policyDecision, rule: ruleCode, category: actionCategory }),
});
const filesSchema = record(json());

function read(name: string): string {
  return readFileSync(new URL(`../../test/${name}`, import.meta.url), 'utf8');
}

function fail(where: string, issues: readonly SchemaIssue[]): never {
  throw new Error(`${where} 不合 protocol：${issues.slice(0, 5).map((i) => `${i.path || '(根)'} ${i.message}`).join('；')}`);
}

/** 全部用例，键是“05 第 14 节第 N 条”；任何一处不合 protocol 都抛错。 */
export function loadCases(): Map<string, DecideCase> {
  const defaults = parseJson(read('decide.defaults.json'), defaultsSchema);
  if (!defaults.ok) fail('decide.defaults.json', defaults.issues);
  const raw = parseJson(read('decide.cases.json'), filesSchema);
  if (!raw.ok) fail('decide.cases.json', raw.issues);
  const out = new Map<string, DecideCase>();
  for (const key of Object.keys(raw.value).sort()) {
    const checked = caseSchema.check(raw.value[key], key);
    if (!checked.ok) fail(key, checked.issues);
    const { input, expect, ...view } = checked.value;
    out.set(key, { view: { ...defaults.value, ...view }, input, expect });
  }
  return out;
}

