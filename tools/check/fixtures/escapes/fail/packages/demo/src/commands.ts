// Subprocess: exec One family, shell Options, spelling command strings
import { exec, execSync, execFile, spawn } from 'node:child_process'; // expect: CR-02, CR-02
import * as cp from 'node:child_process';

export function run(name: string, dir: string, useShell: boolean): void {
  execFile(`git ${name}`, []); // expect: CR-02
  spawn('git ' + name, []); // expect: CR-02
  cp.execFileSync('ls', ['-l', dir], { shell: true }); // expect: CR-02
  cp.spawnSync('ls', [], { shell: '/bin/sh' }); // expect: CR-02
  cp.exec('ls'); // expect: CR-02
  spawn('ls', [], { shell: useShell }); // expect: CR-02
  const loose = { shell: true }; // expect: CR-02
  void loose;
  void exec;
  void execSync;
}
