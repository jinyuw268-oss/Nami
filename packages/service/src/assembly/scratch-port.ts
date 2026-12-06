// 执行环境启动后把 ScratchAdmin 放在这里，本机接口的 scratch.status、scratch.clear 来取（06 第 4.2 节）。
import type { ScratchAdmin } from '@product/contracts';

export const scratchPort: { admin?: ScratchAdmin } = {};
