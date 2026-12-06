// 测试不在 src/ 下，不归 check:purity 管。
import fs from 'node:fs';
export const at = [Date.now(), Math.random(), fs];
