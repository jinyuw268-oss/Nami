// 启动顺序（11 第 9.6 节）：先把 userData、crashDumps、日志目录改到数据目录，再等 ready，ready 之后才启动本机服务、开窗口。
// 改路径必须在 ready 之前；这个顺序放在一个函数里，由测试固定下来。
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
  /** 路径设好之后才调（日志要写进 paths.logs）。 */
  build(paths: ShellPaths): T;
}

export async function bootShell<T extends Startable>(input: BootInput<T>): Promise<T> {
  const paths = configurePaths(input.app, input.dataDir, input.makeDir);
  const shell = input.build(paths);
  await input.app.whenReady();
  shell.start();
  return shell;
}
