// `ready` 之前把 Electron 自己的落盘位置挪进数据目录（11 第 9.6 节“浏览器存储”一行；X0-05 实测这三个调用在 ready 之前有效）：
// 不挪的话 userData 在 ~/Library/Application Support/<应用名>/，沙箱里的命令读得到（ST-1.6）。
// 位置是暂定：<数据目录>/shell/userData、<数据目录>/shell/crashDumps；日志目录就是 00 第 3.7 节的 <数据目录>/logs。
import path from 'node:path';

/** Electron `app` 里用到的三个调用。 */
export interface PathApp {
  setPath(name: 'userData' | 'crashDumps', value: string): void;
  setAppLogsPath(value: string): void;
}

export interface ShellPaths { userData: string; crashDumps: string; logs: string }

export function shellPaths(dataDir: string): ShellPaths {
  return {
    userData: path.join(dataDir, 'shell', 'userData'),
    crashDumps: path.join(dataDir, 'shell', 'crashDumps'),
    logs: path.join(dataDir, 'logs'),
  };
}

/** 必须在 app 的 ready 之前调；dataDir 必须是绝对路径，否则拒绝（相对路径会落在不确定的位置）。 */
export function configurePaths(app: PathApp, dataDir: string, makeDir: (dir: string) => void): ShellPaths {
  if (!path.isAbsolute(dataDir)) throw new Error('数据目录必须是绝对路径');
  const paths = shellPaths(dataDir);
  for (const dir of [paths.userData, paths.crashDumps, paths.logs]) makeDir(dir);
  app.setPath('userData', paths.userData);
  app.setPath('crashDumps', paths.crashDumps);
  app.setAppLogsPath(paths.logs);
  return paths;
}
