// 包装用法一致性用例的目标程序（06b 第 8 节：用附带的 Node 跑测试脚本，三端相同）。
// 用法：node wrap-target.mjs '<动作数组的 JSON>'。按顺序执行每个动作，把结果数组作为一行 JSON 打到标准输出；
// 动作失败不中断，结果里记 { ok: false, code }。最后一个动作是 hold 时不退出，等包装进程来停。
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

// 后台子进程：同组的一个、脱离进程组的一个；进程号写进 pidFile，供运行器在结束后查它们还在不在。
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
