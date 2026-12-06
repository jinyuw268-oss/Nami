// 第一层的工具提供者（04 第 5.1 节的 ToolProvider，id 'fs'）：十二个工具，取决于这次委派有没有声明 fs 层。
import type { Tool, ToolProvider, ToolsetContext } from '@product/contracts';
import type { LocalFs } from './computer.js';
import { commandTools } from './tools-cmd.js';
import type { ToolDeps } from './tools-common.js';
import { fileTools } from './tools-fs.js';

export const FS_PROVIDER_ID = 'fs';

export class FsToolProvider implements ToolProvider {
  readonly id = FS_PROVIDER_ID;
  readonly #deps: ToolDeps;
  readonly #fs: LocalFs;

  constructor(deps: ToolDeps, fs: LocalFs) {
    this.#deps = deps;
    this.#fs = fs;
  }

  /** 只用到声明的层和模型能不能看图，所以参数类型取这两样（ToolsetContext 满足它）。 */
  toolsFor(ctx: Pick<ToolsetContext, 'layers'> & { model: { input: Pick<ToolsetContext['model']['input'], 'images'> } }): Tool[] {
    if (!ctx.layers.includes('fs')) return [];
    return [...fileTools(this.#deps, this.#fs, { images: ctx.model.input.images === true }), ...commandTools(this.#deps, this.#fs)];
  }
}
