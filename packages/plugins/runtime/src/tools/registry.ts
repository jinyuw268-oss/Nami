// 工具登记处（04 第 5.1 节）：合并各提供者的工具，内置工具查名字，第三方工具（插件、MCP）过同一道处理（10 SR-34）。
// Tool 自身不带提供者，管线写 tool.call_requested 时要的 providerId、providerTrust 和原名经 providerOf 查。
import type { Logger, Tool, ToolProvider, ToolRegistry, ToolsetContext, ThirdPartyToolInfo } from '@product/contracts';
import type { PluginId, TrustLevel } from '@product/protocol';
import { utf8Bytes } from '../digest.js';
import { boundaryAtOrBefore, decode } from '../results/utf8.js';

/** 03 第 2.1 节第 4 条的工具名写法。 */
export const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const RESERVED = ['mcp__', 'ext__'];
const MAX_NAME = 64;
const MAX_PLUGIN_SEGMENT = 32;
const MAX_DESCRIPTION_BYTES = 2048;

function sanitize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_]/g, '_');
}

/** mcp__<服务器名>__<工具名>、ext__<插件段>__<工具段> 的映射（04 第 5.1、8.3 节）；重名的序号由登记处加。 */
export function exposedToolName(prefix: 'mcp' | 'ext', owner: string, tool: string): string {
  const ownerSeg = prefix === 'ext' ? sanitize(owner).slice(0, MAX_PLUGIN_SEGMENT) : sanitize(owner);
  const name = `${prefix}__${ownerSeg}__${sanitize(tool)}`;
  return (/^[a-z]/.test(name) ? name : `m${name}`).slice(0, MAX_NAME);
}

export interface ToolOrigin { providerId: string; trust: TrustLevel; name: string }

interface Entry { provider: ToolProvider; trust: TrustLevel; kind: 'builtin' | 'plugin' | 'mcp' }

const kindOf = (providerId: string): Entry['kind'] => (providerId.startsWith('mcp:') ? 'mcp' : providerId.includes('/') ? 'plugin' : 'builtin');

function truncateDescription(text: string): string {
  const bytes = utf8Bytes(text);
  return bytes.length <= MAX_DESCRIPTION_BYTES ? text : decode(bytes.subarray(0, boundaryAtOrBefore(bytes, MAX_DESCRIPTION_BYTES)));
}

export class RuntimeToolRegistry implements ToolRegistry {
  readonly #log: Logger;
  readonly #providers: Entry[] = [];
  readonly #origins = new WeakMap<Tool, ToolOrigin>();
  readonly #listed = new Map<string, ThirdPartyToolInfo[]>();

  constructor(deps: { log: Logger }) {
    this.#log = deps.log;
  }

  /** trust 不给时：内置提供者为 builtin，插件提供者为 third_party；MCP 服务器的提供者由内置的 mcp 插件登记，暂按 builtin。 */
  register(provider: ToolProvider, opts: { trust?: TrustLevel } = {}): void {
    if (this.#providers.some((p) => p.provider.id === provider.id)) throw new Error(`工具提供者重复登记：${provider.id}`);
    const kind = kindOf(provider.id);
    this.#providers.push({ provider, kind, trust: opts.trust ?? (kind === 'plugin' ? 'third_party' : 'builtin') });
  }

  thirdPartyTools(pluginId: PluginId): ThirdPartyToolInfo[] {
    return [...(this.#listed.get(pluginId) ?? [])];
  }

  providerOf(tool: Tool): ToolOrigin | undefined {
    return this.#origins.get(tool);
  }

  async toolsetFor(ctx: ToolsetContext): Promise<Tool[]> {
    const listed: { entry: Entry; tools: Tool[] }[] = [];
    for (const entry of this.#providers) listed.push({ entry, tools: await entry.provider.toolsFor(ctx) });
    const out: { tool: Tool; origin: ToolOrigin }[] = [];
    const taken = new Set<string>();
    const external: { entry: Entry; tool: Tool; slot: number }[] = [];
    for (const { entry, tools } of listed) {
      for (const tool of tools) {
        const origin: ToolOrigin = { providerId: entry.provider.id, trust: entry.trust, name: tool.name };
        if (entry.kind !== 'builtin') {
          if (!TOOL_NAME.test(tool.name)) {
            this.#log.warn('第三方工具名不合 03 的写法，不登记', { providerId: origin.providerId, name: tool.name });
            continue;
          }
          external.push({ entry, tool, slot: out.length });
          out.push({ tool, origin });
          continue;
        }
        const problem = !TOOL_NAME.test(tool.name) ? '不合 03 的写法' : RESERVED.some((r) => tool.name.startsWith(r)) ? '用了保留前缀' : taken.has(tool.name) ? '重名' : null;
        if (problem !== null) {
          this.#log.error(`内置工具名${problem}，后登记的不登记`, { providerId: origin.providerId, name: tool.name });
          continue;
        }
        taken.add(tool.name);
        out.push({ tool, origin });
      }
    }
    this.#exposeExternal(external, out, taken);
    return out.map(({ tool, origin }) => {
      this.#origins.set(tool, origin);
      return tool;
    });
  }

  // 第三方工具的对外名：重名时按（提供者标识，原名）的字典序，第一个不加序号，其余加 _2、_3。
  #exposeExternal(items: { entry: Entry; tool: Tool; slot: number }[], out: { tool: Tool; origin: ToolOrigin }[], taken: Set<string>): void {
    const sorted = [...items].sort((a, b) => {
      const ka = `${a.entry.provider.id}\u0000${a.tool.name}`;
      const kb = `${b.entry.provider.id}\u0000${b.tool.name}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    const fresh = new Map<string, ThirdPartyToolInfo[]>();
    for (const { entry, tool, slot } of sorted) {
      const providerId = entry.provider.id;
      const owner = entry.kind === 'plugin' ? providerId.slice(0, providerId.indexOf('/')) : providerId.slice('mcp:'.length);
      const base = entry.kind === 'plugin' ? exposedToolName('ext', owner, tool.name) : tool.name;
      let exposed = base;
      for (let n = 2; taken.has(exposed); n += 1) exposed = `${base.slice(0, MAX_NAME - `_${n}`.length)}_${n}`;
      taken.add(exposed);
      const description = truncateDescription(tool.description);
      // 原型委托而不是展开：提供者给的可能是类的实例，方法在原型上。
      const wrapped = Object.assign(Object.create(tool) as Tool, { name: exposed, description });
      const current = out[slot];
      if (current !== undefined) out[slot] = { tool: wrapped, origin: current.origin };
      if (entry.kind === 'plugin') {
        const info = fresh.get(owner) ?? [];
        info.push({ providerId, exposedAs: exposed, name: tool.name, description, readOnlyClaimed: tool.readOnly });
        fresh.set(owner, info);
      }
    }
    for (const entry of this.#providers) {
      if (entry.kind !== 'plugin') continue;
      const owner = entry.provider.id.slice(0, entry.provider.id.indexOf('/'));
      this.#listed.set(owner, fresh.get(owner) ?? []);
    }
  }
}
