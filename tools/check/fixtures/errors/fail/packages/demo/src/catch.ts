// Swallow Wrong: Empty catch, without the "expected failure" note catch♪ Back to empty ♪catch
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
    // Expected failure: Notes cannot be empty catch Pass.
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
