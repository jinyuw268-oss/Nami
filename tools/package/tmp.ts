// 每次打包一个私有临时目录：@electron/packager 默认在共用的 $TMPDIR/electron-packager/ 里拆 Electron，几个任务同时打包会互删对方的文件（X0-01 实测）。
// 目录建在 <根>/out/tmp/ 下（CR-15），期间 TMPDIR 指向它，结束无论成败都删掉并还原 TMPDIR。
import fs from 'node:fs';
import path from 'node:path';

export async function withPrivateTmp<T>(root: string, label: string, body: (dir: string) => Promise<T>): Promise<T> {
  const parent = path.join(root, 'out', 'tmp');
  fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, `${label}-`));
  const before = process.env['TMPDIR'];
  process.env['TMPDIR'] = dir;
  try {
    return await body(dir);
  } finally {
    if (before === undefined) delete process.env['TMPDIR'];
    else process.env['TMPDIR'] = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
