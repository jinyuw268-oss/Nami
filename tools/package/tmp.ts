// One private temporary directory per package: @electron/packager Default shared $TMPDIR/electron-packager/It's in there.Electron, several missions pack at the same time and delete each other's files (X0-01 I'm sure it's a good idea.
// Directory is set at < root>/out/tmp/Down (%1)CR-15) Period TMPDIR Point it, and end it, and eliminate it and restore it.TMPDIR.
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
