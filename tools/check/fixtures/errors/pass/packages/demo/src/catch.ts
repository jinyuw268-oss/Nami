// 不应报的写法：预期失败只处理那一种、用到错误变量、.catch 里有实际处理或重新抛出
declare function run(): void;
declare function use(): void;
declare function report(error: unknown): void;
declare function isExpected(error: unknown): boolean;
declare function wrap(error: unknown): Error;
declare function load(): Promise<void>;
declare function log(value: unknown): void;

export function a(): boolean {
  try {
    run();
    return true;
  } catch (error) {
    // 预期失败：run 失败时返回 false，其余错误继续抛
    if (isExpected(error)) return false;
    throw error;
  }
}

export function b(): void {
  try {
    run();
  } catch {
    // 预期失败：文件不存在时当作空配置
    use();
  }
}

export function c(): void {
  try { run(); } catch (e) { report(e); }
}

export function d(): Promise<void> {
  return load().catch((error: unknown) => report(error));
}

export function e(): Promise<void> {
  return load().catch((error) => {
    throw wrap(error);
  });
}

export function f(): Promise<number> {
  return load().then(() => 1, (error) => {
    log(error);
    return 0;
  });
}

export function g(): void {
  try { run(); } catch ({ message }) { log(message); }
}

export function h(): void {
  try { run(); } finally { use(); }
}

export function i(promise: Promise<void>): Promise<void> {
  return promise.catch(report);
}
