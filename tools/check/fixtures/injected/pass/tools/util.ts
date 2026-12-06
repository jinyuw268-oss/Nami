// tools/ 不在 check:injected 的范围里（11 第 3.2 节：packages/）
export const started = Date.now();
export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
