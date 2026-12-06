// It's not supposed to be written: the only thing that's going to fail is to deal with the wrong variable.catch It's actually handled or re-spat.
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
    // Expected failure: run Return when Failed false The rest of the mistakes continue to be thrown.
    if (isExpected(error)) return false;
    throw error;
  }
}

export function b(): void {
  try {
    run();
  } catch {
    // Expected failure: empty configuration when files do not exist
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
