// FakeToolProvider (11 Section 5.4): Tools test_echo And the gates.test_gate (11) Section 7.1 Gate).
// The gate's "tool running."tool.call_started The Queen of the West is a great man.tool.call_finished The window is holding until the test is done.killWhen At this point in time, kill process (11 § 7.2).
// testkit Do not refer to plugin (00 Section 7): Parameter validation protocol♪ The way the tools are made ♪contracts It's...Tool;to be delivered runtime It's...providers Or any tool extension point registered.
// Category collab: the verdict is always set, no questions asked, the gate is only about timing, not approval.
import type { JsonSchemaObject, Tool, ToolExecContext, ToolOutcome, ToolProvider, ToolsetContext } from '@product/contracts';
import { object, string, type Schema } from '@product/protocol';
import { markTestOnly } from '../accept/test-only.js';

markTestOnly('@@test-only@@/fake-tools');

/** Gate: Test call release (gate Only when it's released; the gates are open. Only in the same process.*/
export class Gates {
  readonly #open = new Set<string>();
  readonly #held = new Map<string, Set<() => void>>();
  readonly #entered = new Map<string, { promise: Promise<void>; resolve: () => void }>();

  release(gate: string): void {
    this.#open.add(gate);
    for (const wake of this.#held.get(gate) ?? []) wake();
    this.#held.delete(gate);
  }

  /** Once.test_gate Call this gate and cash it when you wait.*/
  entered(gate: string): Promise<void> {
    return this.#enteredOf(gate).promise;
  }

  /** Waiting for the gate, sorted by name.*/
  waiting(): string[] {
    return [...this.#held.keys()].sort();
  }

  /** Pay when you're released.true, cashed when interrupted false. */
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
