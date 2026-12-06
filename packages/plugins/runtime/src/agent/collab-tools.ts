// 内置协作工具（04 第 6 节）：交付、放弃、提问、通知、回答、提出/修订方案、退回、汇报
// （complete、deliver、fail、ask、send_message、reply、propose_plan、revise_plan、return_for_revision、report_status）。
// 能问谁（拟方案、单独交代只能问用户）、跨根任务的收件人由协作编排核对（04b 第 7 节），工具只转交；要等的由结果里的 yield 告诉循环。
// 工具只把参数交给协作接口；核对和写事件多半归协作编排（04b 第 6 节），report_status 由 runtime 代写 agent.status_claimed（来源性质 model）。
// 所有协作工具都是 interrupt finish、超时 10 秒、只读，类别 collab（04 第 6.2 节）；一句话的摘要由代码生成，不放模型写的字。
import type { CollabPort, CollabResult, JsonSchemaObject, Tool, ToolExecContext, ToolOutcome, ToolProvider, ToolsetContext } from '@product/contracts';
import { array, id, literal, object, optional, planChange, planItemInput, statusClaim, string, union, type Schema } from '@product/protocol';

const SUMMARY_MAX = 60;
const text = string({ minLength: 1 });
const output = union(
  object({ key: optional(string()), kind: literal('file'), path: text }),
  object({ key: optional(string()), kind: literal('text'), name: text, text: string() }),
  object({ key: optional(string()), kind: literal('url'), name: text, url: text }),
);
const deliverArgs = object({ summary: text, outputs: optional(array(output)), artifacts: optional(array(id('art'))) });
const completeArgs = object({ outputs: array(output), summary: text });
const failArgs = object({ reason: text, summary: optional(text) });
const sendArgs = object({ to: text, summary: text, body: text });
const askArgs = object({ to: text, summary: text, question: text });
const replyArgs = object({ messageId: id('msg'), summary: text, answer: text });
const proposeArgs = object({ items: array(planItemInput, { minLength: 1, maxLength: 20 }), rationale: text });
const reviseArgs = object({ changes: array(planChange, { minLength: 1, maxLength: 20 }), reason: text });
const returnArgs = object({ taskId: id('tsk'), reason: text });
const reportArgs = object({ claims: array(statusClaim, { minLength: 1 }), text });

const OUTPUT_SCHEMA: JsonSchemaObject = {
  type: 'object',
  description: 'kind 为 file 时写 path（工作文件夹内的相对路径）；text 时写 name 和 text；url 时写 name 和 url',
  properties: {
    key: { type: 'string' }, kind: { type: 'string', enum: ['file', 'text', 'url'] },
    path: { type: 'string' }, name: { type: 'string' }, text: { type: 'string' }, url: { type: 'string' },
  },
  required: ['kind'],
};
const SUMMARY_SCHEMA: JsonSchemaObject = { type: 'string', description: `一句话，不超过 ${SUMMARY_MAX} 个字` };

type Role = ToolsetContext['assignment'];

interface CollabToolSpec<A> {
  name: string; title: string; description: string; inputSchema: JsonSchemaObject; args: Schema<A>;
  /** 04 第 6.1 节的“谁在什么时候能用”。 */
  offered(a: Role): boolean;
  summarize(args: A): string;
  call(port: CollabPort, args: A): Promise<CollabResult>;
}

function validator<A>(schema: Schema<A>): (args: unknown) => A | { error: string } {
  return (args) => {
    const checked = schema.check(args);
    if (!checked.ok) return { error: checked.issues.map((i) => `${i.path === '' ? '参数' : i.path}：${i.message}`).join('；') };
    const summary: unknown = Reflect.get(Object(checked.value), 'summary');
    if (typeof summary === 'string' && [...summary].length > SUMMARY_MAX) return { error: `summary 不超过 ${SUMMARY_MAX} 个字` };
    return checked.value;
  };
}

function outcomeOf(r: CollabResult): ToolOutcome {
  const problems = r.problems === undefined || r.problems.length === 0 ? '' : `\n${r.problems.map((p, i) => `${i + 1}. ${p}`).join('\n')}`;
  return { ok: r.ok, content: [{ kind: 'text', text: `${r.text}${problems}` }], effectsComplete: true, ...(r.yield === undefined ? {} : { yield: r.yield }) };
}

function portOf(ctx: ToolExecContext, name: string): CollabPort {
  if (ctx.collab === undefined) throw new Error(`协作工具 ${name} 没拿到协作接口`);
  return ctx.collab;
}

function collabTool<A>(spec: CollabToolSpec<A>): { offered(a: Role): boolean; tool: Tool<A> } {
  return { offered: spec.offered, tool: {
    name: spec.name, title: spec.title, description: spec.description, inputSchema: spec.inputSchema,
    category: 'collab', readOnly: true, interrupt: 'finish', timeoutMs: 10_000,
    validate: validator(spec.args),
    facts: (args) => ({ tool: spec.name, category: 'collab', readOnly: true, summary: spec.summarize(args) }),
    summarize: spec.summarize,
    execute: async (args, ctx) => outcomeOf(await spec.call(portOf(ctx, spec.name), args)),
  } };
}

const outputs = (n: number): string => (n === 0 ? '' : `（${n} 份产出）`);

const PLAN_ITEM_SCHEMA: JsonSchemaObject = {
  type: 'object',
  description: '一项方案：负责人用 existing（已有 Agent）或 new（新建）；dependsOn 写本方案里的 itemId',
  properties: {
    itemId: { type: 'string' }, title: { type: 'string' }, brief: { type: 'string' },
    assignee: { type: 'object' }, layers: { type: 'array', items: { type: 'string', enum: ['fs', 'browser', 'desktop'] } },
    dependsOn: { type: 'array', items: { type: 'string' } },
    expectedOutputs: { type: 'array', items: { type: 'object' } },
    sites: { type: 'array', items: { type: 'string' } },
    provider: { type: 'string' },
    userAttachments: { type: 'array', items: { type: 'string' } },
  },
  required: ['itemId', 'title', 'brief', 'assignee', 'layers', 'dependsOn', 'expectedOutputs'],
};

const SPECS = [
  collabTool({
    name: 'propose_plan', title: '提出拆分方案',
    description: '提出或重提整份拆分方案：items 1 至 20 项，rationale 说明为什么这样拆。通过后等用户确认，确认前子 Agent 不开工。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['items', 'rationale'],
      properties: {
        items: { type: 'array', minItems: 1, maxItems: 20, items: PLAN_ITEM_SCHEMA },
        rationale: { type: 'string', description: '为什么这样拆' },
      },
    },
    args: proposeArgs,
    offered: (a) => a.purpose === 'plan',
    summarize: (a) => `提出方案（${a.items.length} 项）`,
    call: (port, a) => port.proposePlan(a.items, a.rationale),
  }),
  collabTool({
    name: 'revise_plan', title: '修改方案',
    description: '按 changes 增删改方案项并写 reason。拟方案时仍等用户确认；统筹时修订直接生效并标明。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['changes', 'reason'],
      properties: {
        changes: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object' } },
        reason: { type: 'string', description: '为什么这样改' },
      },
    },
    args: reviseArgs,
    offered: (a) => a.purpose === 'plan' || (a.purpose === 'work' && a.role === 'lead'),
    summarize: (a) => `修改方案（${a.changes.length} 处）`,
    call: (port, a) => port.revisePlan(a.changes, a.reason),
  }),
  collabTool({
    name: 'deliver', title: '交付根任务',
    description: '交付整个任务。新产出写在 outputs，已有产出（子任务交来的）写在 artifacts；单独交代时答案写在 summary 里。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['summary'],
      properties: { summary: SUMMARY_SCHEMA, outputs: { type: 'array', items: OUTPUT_SCHEMA }, artifacts: { type: 'array', items: { type: 'string' } } },
    },
    args: deliverArgs,
    offered: (a) => a.purpose === 'work' && (a.role === 'lead' || a.role === 'solo'),
    summarize: (a) => `交付根任务${outputs((a.outputs?.length ?? 0) + (a.artifacts?.length ?? 0))}`,
    call: (port, a) => port.deliver(a.summary, a.outputs, a.artifacts),
  }),
  collabTool({
    name: 'complete', title: '交付子任务',
    description: '交付分给你的子任务：outputs 列出产出，summary 一句话说明。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['outputs', 'summary'],
      properties: { outputs: { type: 'array', items: OUTPUT_SCHEMA }, summary: SUMMARY_SCHEMA },
    },
    args: completeArgs,
    offered: (a) => a.purpose === 'work' && a.role === 'member',
    summarize: (a) => `交付子任务${outputs(a.outputs.length)}`,
    call: (port, a) => port.complete(a.outputs, a.summary),
  }),
  collabTool({
    name: 'send_message', title: '发通知',
    description: '给用户或同一根任务团队里的 Agent 发通知：to 写 user、Agent 标识或团队名单里的名字；不进入等待。单独交代时只能发给用户。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['to', 'summary', 'body'],
      properties: {
        to: { type: 'string', description: "收件方：'user'，或团队名单里的 Agent" },
        summary: SUMMARY_SCHEMA,
        body: { type: 'string' },
      },
    },
    args: sendArgs,
    offered: (a) => a.purpose === 'work' || a.purpose === 'consult',
    summarize: (a) => (a.to === 'user' ? '通知用户' : '通知别的 Agent'),
    call: (port, a) => port.sendMessage(a.to, a.summary, a.body),
  }),
  collabTool({
    name: 'ask', title: '提问',
    description: '向用户或队友提问并等回答：to 写 user、Agent 标识或团队名单里的名字；拟方案和单独交代时只能问用户。问完这一批调用结束后会停下来等，回答到了再继续。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['to', 'summary', 'question'],
      properties: { to: { type: 'string', description: "收件方：'user'，或团队名单里的 Agent" }, summary: SUMMARY_SCHEMA, question: { type: 'string' } },
    },
    args: askArgs,
    offered: (a) => a.purpose !== 'consult',
    summarize: (a) => (a.to === 'user' ? '向用户提问' : '向别的 Agent 提问'),
    call: (port, a) => port.ask(a.to, a.summary, a.question),
  }),
  collabTool({
    name: 'reply', title: '回答',
    description: '回答别人问自己的开着的提问：messageId 是那条提问，summary 一句话，answer 是正文。答疑委派答完即结束。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['messageId', 'summary', 'answer'],
      properties: { messageId: { type: 'string' }, summary: SUMMARY_SCHEMA, answer: { type: 'string' } },
    },
    args: replyArgs,
    offered: (a) => a.purpose === 'work' || a.purpose === 'consult',
    summarize: () => '回答提问',
    call: (port, a) => port.reply(a.messageId, a.summary, a.answer),
  }),
  collabTool({
    name: 'fail', title: '放弃',
    description: '做不了时放弃这个任务，reason 写清卡在哪里。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['reason'],
      properties: { reason: { type: 'string' }, summary: SUMMARY_SCHEMA },
    },
    args: failArgs,
    offered: (a) => a.purpose !== 'consult',
    summarize: () => '放弃这个任务',
    call: (port, a) => port.fail(a.reason, a.summary),
  }),
  collabTool({
    name: 'return_for_revision', title: '退回上游',
    description: '把已完成的上游任务退回重做：taskId 是直接依赖的上游或由主管指定；reason 说明要改什么。退回后这一批调用结束会停下来等上游。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['taskId', 'reason'],
      properties: { taskId: { type: 'string' }, reason: { type: 'string' } },
    },
    args: returnArgs,
    offered: (a) => a.purpose === 'work' && a.role !== 'solo',
    summarize: () => '退回上游修改',
    call: (port, a) => port.returnForRevision(a.taskId, a.reason),
  }),
  collabTool({
    name: 'report_status', title: '汇报进度',
    description: '向用户汇报任务进度：claims 列出各任务的自述状态，text 是说明。只作标注，不改记录里的实际状态。',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['claims', 'text'],
      properties: {
        claims: {
          type: 'array', minItems: 1,
          items: {
            type: 'object', additionalProperties: false, required: ['taskId', 'status'],
            properties: {
              taskId: { type: 'string' },
              status: { type: 'string', enum: ['completed', 'in_progress', 'failed', 'blocked'] },
            },
          },
        },
        text: { type: 'string' },
      },
    },
    args: reportArgs,
    offered: (a) => a.purpose === 'work' && a.role === 'lead',
    summarize: (a) => `汇报进度（${a.claims.length} 项）`,
    call: (port, a) => port.reportStatus(a.claims, a.text),
  }),
] as const;

/** 工具提供者 collab（04 第 5.1 节）。 */
export function collabToolProvider(): ToolProvider {
  return {
    id: 'collab',
    toolsFor: (ctx): Tool[] => SPECS.filter((t) => t.offered(ctx.assignment)).map((t) => t.tool),
  };
}
