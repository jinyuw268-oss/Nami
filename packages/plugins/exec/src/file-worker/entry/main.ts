// Access script for the document work process (06 Section 3.2; entry is shown separately)entry/, access.json It's...stdio Only let this directory go.
// With application, with the sandbox starter.Node Start: node --disable-sigusr1<Script> <backup suspense directory> > <In the environment, no NODE_OPTIONS (06 Section 3.4)
// Pack it in a single file (packaging/macos/bundle.json It's...bundles One of them, output.service/file-worker.mjs).
// Input output is standard input output; backup suspense directory specified by the machine service (in this case)Agent Draft areas tmp/Down, in the sandbox, in the service.
import { runFileWorker } from '../worker.js';

const backupDir = process.argv[2];
if (backupDir === undefined || backupDir === '') {
  process.stderr.write('用法：file-worker <备份暂存目录>\n');
  process.exitCode = 2;
} else {
  await runFileWorker({ input: process.stdin, output: process.stdout, backupDir });
}
