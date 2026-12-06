// Target procedure for consistent use of packaging (in the case of a uniform use)06b Section 8: Use of incidental Node Run the test script, same three-end.
// Usage: node wrap-target.mjs'"'"As in action arrays JSON> >. Perform each action sequentially, with the result array as a line JSON (a) To standard output;
// The action failed without interruption, and the result is {%1}ok: false, code The last move is...hold Don't quit. Wait for the packing to stop.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

const actions = JSON.parse(process.argv[2] ?? '[]');
const results = [];

function failure(error) {
  return { ok: false, code: typeof error?.code === 'string' ? error.code : String(error) };
}

function connect(port, socketPath) {
  return new Promise((resolve) => {
    const socket = socketPath === undefined ? net.connect({ host: '127.0.0.1', port }) : net.connect(socketPath);
    socket.once('connect', () => { socket.destroy(); resolve({ ok: true }); });
    socket.once('error', (error) => resolve(failure(error)));
  });
}

function listen() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (error) => resolve(failure(error)));
    server.listen(0, '127.0.0.1', () => { server.close(); resolve({ ok: true }); });
  });
}

function readStdin() {
  const chunks = [];
  const buffer = Buffer.alloc(65536);
  for (;;) {
    let n = 0;
    try {
      n = fs.readSync(0, buffer, 0, buffer.length, null);
    } catch (error) {
      if (error.code === 'EAGAIN') continue;
      if (error.code === 'EOF') break;
      throw error;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buffer.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Backstage process: one in the same group, one in the exit process group; process number written pidFile The operator will check if they're still there after the end.
function spawnSleepers(action) {
  const pids = {};
  const sleeper = ['-e', 'process.on("SIGTERM", () => process.exit(0)); setInterval(() => {}, 1000);'];
  if (action.inGroup) {
    const child = spawn(process.execPath, sleeper, { stdio: 'ignore' });
    child.unref();
    pids.inGroup = child.pid;
  }
  if (action.detached) {
    const child = spawn(process.execPath, sleeper, { stdio: 'ignore', detached: true });
    child.unref();
    pids.detached = child.pid;
  }
  fs.writeFileSync(action.pidFile, JSON.stringify(pids));
  return { ok: true };
}

async function run(action) {
  try {
    switch (action.op) {
      case 'write': fs.writeFileSync(action.path, action.data ?? 'x'); return { ok: true };
      case 'read': return { ok: true, data: fs.readFileSync(action.path, 'utf8') };
      case 'mkdir': fs.mkdirSync(action.path, { recursive: true }); return { ok: true };
      case 'rename': fs.renameSync(action.from, action.to); return { ok: true };
      case 'symlink': fs.symlinkSync(action.target, action.path); return { ok: true };
      case 'connect': return await connect(action.port);
      case 'connectUnix': return await connect(undefined, action.path);
      case 'listen': return await listen();
      case 'stdin': return { ok: true, data: readStdin() };
      case 'envNames': return { ok: true, data: Object.keys(process.env).sort() };
      case 'kill': process.kill(action.pid, action.signal ?? 'SIGTERM'); return { ok: true };
      case 'spawn': {
        const child = spawnSync(action.program, action.args ?? [], { encoding: 'utf8' });
        if (child.error !== undefined) return failure(child.error);
        return child.status === 0 ? { ok: true, data: child.stdout.trim() } : { ok: false, code: `exit ${child.status}` };
      }
      case 'sleepers': return spawnSleepers(action);
      case 'ignoreTerm': process.on('SIGTERM', () => {}); return { ok: true };
      default: return { ok: false, code: `unknown op ${action.op}` };
    }
  } catch (error) {
    return failure(error);
  }
}

let exitCode = 0;
let hold = false;
for (const action of actions) {
  if (action.op === 'exit') { exitCode = action.code; break; }
  if (action.op === 'hold') { hold = true; break; }
  results.push(await run(action));
}
process.stdout.write(`${JSON.stringify(results)}\n`);
if (hold) {
  const ready = actions.find((action) => action.op === 'hold').ready;
  fs.writeFileSync(ready, String(process.pid));
  setInterval(() => {}, 1000);
} else {
  process.stdout.write('', () => process.exit(exitCode));
}
