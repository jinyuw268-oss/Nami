// Order of commencement (11 Section 9.6): First insert userData, crashDumps, the log directory goes to the data directory and waits ready, ready I'll start my own service, open the window.
// The rerouting must be ready Before; this sequence is in a function, fixed by the test.
import { configurePaths, type PathApp, type ShellPaths } from './paths.js';

export interface AppLike extends PathApp {
  whenReady(): Promise<void>;
}

export interface Startable {
  start(): void;
}

export interface BootInput<T extends Startable> {
  app: AppLike;
  dataDir: string;
  makeDir(dir: string): void;
  /** Set the path and then adjust it. (Log to be written)paths.logs). */
  build(paths: ShellPaths): T;
}

export async function bootShell<T extends Startable>(input: BootInput<T>): Promise<T> {
  const paths = configurePaths(input.app, input.dataDir, input.makeDir);
  const shell = input.build(paths);
  await input.app.whenReady();
  shell.start();
  return shell;
}
