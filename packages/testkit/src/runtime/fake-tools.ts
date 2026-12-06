// FakeToolProvider（11 第 5.4 节）：工具 test_echo 和闸门工具 test_gate（11 第 7.1 节的 Gate）。
// 闸门把“工具运行中”（tool.call_started 已落盘、tool.call_finished 之前）的窗口撑到测试放行为止，配 killWhen 在这个时点杀进程（11 第 7.2 节）。
// testkit 不引用插件（00 第 7 节）：参数校验用 protocol 的模式，工具实现 contracts 的 Tool；交给 runtime 的 providers 或任一工具扩展点登记。
// 类别取 collab：判定一律放行、不问，闸门只管时机，不掺进审批。
import type { JsonSchemaObject, Tool, ToolExecContext, ToolOutcome, ToolProvider, ToolsetContext } from '@product/contracts';
import { object, string, type Schema } from '@product/protocol';
import { markTestOnly } from '../accept/test-only.js';

markTestOnly('@@test-only@@/fake-tools');

/** 闸门：测试调用 release(gate) 才放行；放行过的闸门一直开着。只在同一进程里用。 */
export class Gates {
  readonly #open = new Set<string>();
  readonly #held = new Map<string, Set<() => void>>();
  readonly #entered = new Map<string, { promise: Promise<void>; resolve: () => void }>();

  release(gate: string): void {
    this.#open.add(gate);
    for (const wake of this.#held.get(gate) ?? []) wake();
    this.#held.delete(gate);
  }

  /** 有一次 test_gate 调用在这个闸门前等着时兑现（之前已经等过的也算）。 */
  entered(gate: string): Promise<void> {
    return this.#enteredOf(gate).promise;
  }

  /** 正在等的闸门，按名字排序。 */
  waiting(): string[] {
    return [...this.#held.keys()].sort();
  }

  /** 放行时兑现 true，被打断时兑现 false。 */
  pass(gate: string, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    if (this.#open.has(gate)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const held = this.#held.get(gate) ?? new Set<() => void>();
      this.#held.set(gate, held);
      const leave = (passed: boolean) => (): void => {
        held.delete(wake);
        if (held.size === 0 && this.#held.get(gate) === held) this.#held.delete(gate);
        signal.removeEventListener('abort', stop);
        resolve(passed);
      };
      const wake = leave(true);
      const stop = leave(false);
      held.add(wake);
      signal.addEventListener('abort', stop, { once: true });
      this.#enteredOf(gate).resolve();
    });
  }

  #enteredOf(gate: string): { promise: Promise<void>; resolve: () => void } {
    let found = this.#entered.get(gate);
    if (found === undefined) {
      let resolve = (): void => undefined;
      const promise = new Promise<void>((r) => { resolve = r; });
      found = { promise, resolve };
      this.#entered.set(gate, found);
    }
    return found;
  }
}

const ONE_HOUR_MS = 3_600_000;

function validator<A>(schema: Schema<A>): (args: unknown) => A | { error: string } {
  return (args) => {
    const checked = schema.check(args);
    return checked.ok ? checked.value : { error: checked.issues.map((i) => `${i.path === '' ? '参数' : i.path}：${i.message}`).join('；') };
  };
}

function testTool<A>(spec: {
  name: string; title: string; description: string; inputSchema: JsonSchemaObject; args: Schema<A>; interrupt: Tool['interrupt'];
  summarize(args: A): string; execute(args: A, ctx: ToolExecContext): Promise<ToolOutcome>;
}): Tool<A> {
  return {
    name: spec.name, title: spec.title, description: spec.description, inputSchema: spec.inputSchema,
    category: 'collab', readOnly: true, interrupt: spec.interrupt, timeoutMs: ONE_HOUR_MS,
    validate: validator(spec.args),
    facts: (args) => ({ tool: spec.name, category: 'collab', readOnly: true, summary: spec.summarize(args) }),
    summarize: spec.summarize, execute: spec.execute,
  };
}

const text = (value: string): ToolOutcome => ({ ok: true, content: [{ kind: 'text', text: value }], effectsComplete: true });

export class FakeToolProvider implements ToolProvider {
  readonly id = 'test';
  readonly gates: Gates;

  constructor(opts: { gates?: Gates } = {}) {
    this.gates = opts.gates ?? new Gates();
  }

  toolsFor(_ctx?: ToolsetContext): Tool[] {
    const echo = testTool({
      name: 'test_echo', title: '回声', description: '把 text 原样返回（测试用）',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      args: object({ text: string() }), interrupt: 'finish',
      summarize: () => '回声', execute: (args) => Promise.resolve(text(args.text)),
    });
    const gate = testTool({
      name: 'test_gate', title: '闸门', description: '等测试放行名为 gate 的闸门才返回（测试用）',
      inputSchema: { type: 'object', properties: { gate: { type: 'string' } }, required: ['gate'] },
      args: object({ gate: string({ minLength: 1 }) }), interrupt: 'abort',
      summarize: (args) => `等闸门 ${args.gate}`,
      execute: async (args, ctx) => (await this.gates.pass(args.gate, ctx.signal)
        ? text(`闸门 ${args.gate} 已放行`)
        : { ok: false, content: [{ kind: 'text', text: `等闸门 ${args.gate} 时被打断` }], effectsComplete: true, error: { kind: 'cancelled', message: '被打断' } }),
    });
    return [echo, gate];
  }
}
