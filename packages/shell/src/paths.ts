// `ready`Before you put Electron (b) Move your own landing disk position into the data directory (11 section 9.6, line "Store of browsers"); X0-05 It's been measured that these three calls were made in ready Previously valid:
// If you don't move, userData~ On ~Library/Application Support/<Applicable name> /, command in sandbox readable (ST-1.6).
// _Other Organiser shell/userData, <Data Catalogue> /shell/crashDumps;the log catalogue is 00 <Data Catalogue>/logs.
import path from 'node:path';

/** Electron `app`Three calls in.*/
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

/** It must be.app It's...ready (a) Prior transfers; dataDir It has to be absolute, otherwise it will be rejected (relative path will fall in uncertain position).*/
export function configurePaths(app: PathApp, dataDir: string, makeDir: (dir: string) => void): ShellPaths {
  if (!path.isAbsolute(dataDir)) throw new Error('数据目录必须是绝对路径');
  const paths = shellPaths(dataDir);
  for (const dir of [paths.userData, paths.crashDumps, paths.logs]) makeDir(dir);
  app.setPath('userData', paths.userData);
  app.setPath('crashDumps', paths.crashDumps);
  app.setAppLogsPath(paths.logs);
  return paths;
}
