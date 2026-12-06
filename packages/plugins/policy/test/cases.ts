// decide.cases.json 05 Section 14: Each case is PolicyView Any sub-column added input, expect It's not written.decide.defaults.json.
// Read it with a field-by-field.protocol And check it out before using the data to get the same.protocol Float A6 Report.sandboxed, descriptionHash).
// PageSignals Yes.contracts No verification. Here's a copy of it by field.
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

// GrantState = Grant Extrapolated (05 § 13.1): two and a half each as self-checked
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

/** All use examples, key "05, Section 14"N"Legs"; any inconsistency protocol It's all wrong.*/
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

