// 草稿区的位置（06 第 3.1 节 D-03）：系统临时目录下 product-scratch/<agentId>/ 分 tmp/（委派结束清空）和 cache/（保留）；
// 同一层的 _shell/ 放 shell 设置快照（3.4），它在沙箱策略的 writeDeny 里，命令改不了。
// 系统临时目录由调用方用 Node 自带的接口取到真实路径后传进来，这里不写任何系统路径。
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export const SCRATCH_DIR_NAME = 'product-scratch';
const SHELL_DIR_NAME = '_shell';
/** 快照文件名，06 第 3.1 节写的是 snapshot.zsh。 */
const SNAPSHOT_FILE_NAME = 'snapshot.zsh';

export interface ScratchLayout {
  /** product-scratch/<agentId>：平台清单里的变量 ${scratch}。 */
  root: string;
  /** 命令的临时目录（TMPDIR 指向这里），委派结束时清空。 */
  tmp: string;
  /** 工具缓存（npm、pip 等），保留，超过 2 GB 从最旧的删。 */
  cache: string;
}

/** 草稿区总目录：product-scratch/，所有 Agent 的草稿区和 _shell 都在它下面。 */
export function scratchBase(tempRoot: string): string {
  return join(tempRoot, SCRATCH_DIR_NAME);
}

export function scratchLayout(tempRoot: string, agentId: string): ScratchLayout {
  // agentId 来自本产品自己的标识（agt_ 加字符），不含路径分隔符；这里再挡一次，免得拼出越级的路径
  if (agentId === '' || agentId.includes('/') || agentId.includes('\\') || agentId === '.' || agentId === '..' || agentId === SHELL_DIR_NAME) {
    throw new RangeError(`不能当草稿区目录名：${agentId}`);
  }
  const root = join(scratchBase(tempRoot), agentId);
  return { root, tmp: join(root, 'tmp'), cache: join(root, 'cache') };
}

export interface ShellSnapshotLocation { dir: string; file: string }

export function shellSnapshotLocation(tempRoot: string): ShellSnapshotLocation {
  const dir = join(scratchBase(tempRoot), SHELL_DIR_NAME);
  return { dir, file: join(dir, SNAPSHOT_FILE_NAME) };
}

/** 建好 tmp/、cache/（只有本用户可进）；已经有了不报错。 */
export async function ensureScratch(layout: ScratchLayout): Promise<void> {
  await mkdir(layout.tmp, { recursive: true, mode: 0o700 });
  await mkdir(layout.cache, { recursive: true, mode: 0o700 });
}
