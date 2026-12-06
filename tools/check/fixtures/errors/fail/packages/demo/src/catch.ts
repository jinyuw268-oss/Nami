// 吞错的写法：空 catch、没用到错误变量、不带“预期失败”注释的 catch {}、回调为空的 .catch
declare function run(): void;
declare function cleanup(): void;
declare function load(): Promise<void>;
declare function ok(): void;

export function a(): void {
  try {
    run();
  } catch { // expect: CR-05
  }
}

export function b(): void {
  try { run(); } catch (e) {} // expect: CR-05
}

export function c(): void {
  try {
    run();
  } catch (error) { // expect: CR-05
    cleanup();
  }
}

export function d(): void {
  try {
    run();
  } catch { // expect: CR-05
    cleanup();
  }
}

export function e(): void {
  try {
    run();
  } catch (error) { // expect: CR-05
    // 预期失败：注释不能让空的 catch 过关
  }
}

export function f(): Promise<void> {
  return load().catch(() => {}); // expect: CR-05
}

export function g(): Promise<void> {
  return load().catch(() => undefined); // expect: CR-05
}

export function h(): Promise<void> {
  return load().catch(function () { return; }); // expect: CR-05
}

export function i(): Promise<void> {
  return load().catch(() => void 0); // expect: CR-05
}

export function j(): Promise<void> {
  return load().then(ok, () => {}); // expect: CR-05
}

export function k(): void {
  try {
    run();
  } catch ({ message }) { // expect: CR-05
    cleanup();
  }
}
