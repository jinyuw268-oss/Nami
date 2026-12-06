// npm run fault (11) Section 7.1: Command-driven means of injection. There is only one macOS Disk Small (Pk)V-11-10) other systems drive phase 10, 11, rewritten.
//   npm run fault -- smalldisk mount --dir <out/tmp/The list below > [--size-mb 8]
//   npm run fault -- smalldisk fill --mount♪ Mount point ♪
//   npm run fault -- smalldisk release --mount- [Stammers]bytes< Bytes >
//   npm run fault -- smalldisk unmount --mount♪ Mount point ♪
// Exit code: 0 Success, 2 Error in tool, 3 Environment not satisfactory (no)macOS)...The result is a line JSON Hit it on the standard output.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { fill, mount, release, unmount, type Runner } from './macos-smalldisk.js';

const run: Runner = (file, args) => {
  const result = spawnSync(file, args, { encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
};

function main(argv: readonly string[]): number {
  const { positionals, values } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: { dir: { type: 'string' }, mount: { type: 'string' }, 'size-mb': { type: 'string' }, bytes: { type: 'string' } },
  });
  const [driver, action] = positionals;
  if (driver !== 'smalldisk') throw new Error(`不认识的故障驱动：${driver ?? '（没给）'}；现在只有 smalldisk`);
  if (process.platform !== 'darwin') {
    process.stderr.write('smalldisk 只能在 macOS 上用（hdiutil）；其他系统的驱动阶段 10、11 再写\n');
    return 3;
  }
  const need = (name: 'dir' | 'mount' | 'bytes'): string => {
    const value = values[name];
    if (value === undefined) throw new Error(`smalldisk ${action ?? ''} 要 --${name}`);
    return value;
  };
  let result: unknown;
  if (action === 'mount') result = mount({ dir: need('dir'), sizeMb: Number(values['size-mb'] ?? '8') }, run);
  else if (action === 'fill') result = { written: fill(need('mount'), (file, chunk) => fs.appendFileSync(file, chunk)) };
  else if (action === 'release') result = { remaining: release(need('mount'), Number(need('bytes'))) };
  else if (action === 'unmount') {
    unmount(need('mount'), run);
    result = { unmounted: need('mount') };
  } else throw new Error(`smalldisk 不认识的动作：${action ?? '（没给）'}；可用 mount、fill、release、unmount`);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`fault: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
