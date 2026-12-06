// Tool providers at the first tier (04 Section 5.1.ToolProvider, id 'fs': Twelve tools, depending on whether the assignment is declared fs Layer.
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

  /** Only the layers and models of the declaration can be used to see the map, so the parameter type takes both (in the case of the ToolsetContext Meet it.*/
  toolsFor(ctx: Pick<ToolsetContext, 'layers'> & { model: { input: Pick<ToolsetContext['model']['input'], 'images'> } }): Tool[] {
    if (!ctx.layers.includes('fs')) return [];
    return [...fileTools(this.#deps, this.#fs, { images: ctx.model.input.images === true }), ...commandTools(this.#deps, this.#fs)];
  }
}
