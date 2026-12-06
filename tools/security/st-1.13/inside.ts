// Half of the sandbox: send the same two signals in the default sandbox with a command tool that is ready to produce.
// No new signal portals, no more light.SandboxPolicy Same as in...packages/plugins/exec The real sandbox test:
// startCommand, boundary Yes workspace_auto + enforce.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { FsContext } from '@product/contracts';
import {
  HelperSandboxLauncher, ProxyNetBroker, ProxyPortPool, ProxyRuns, SandboxPolicySource, startCommand,
  type ExecSettings,
} from '@product/exec';
import type { AgentId, TaskId, ToolCallId } from '@product/protocol';
import { ensureRealHelper, FakeClock, MemoryBlobs, SeededIds, tempDir } from '@product/testkit';
import { loadPlatform } from '../sandbox/fixture.js';
import { interpretSend, shellCommand, type InsideSender, type Method } from './send.js';

export interface InsideRun {
  readonly send: InsideSender;
  close(): Promise<void>;
}

function listenLoopback(): Promise<{ server: net.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => { socket.destroy(); });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('没有拿到代理端口'));
      else resolve({ server, port: address.port });
    });
  });
}

function closeServers(servers: readonly net.Server[]): Promise<void> {
  return new Promise((resolve) => {
    let left = servers.length;
    if (left === 0) { resolve(); return; }
    for (const server of servers) {
      server.close(() => { left -= 1; if (left === 0) resolve(); });
    }
  });
}

/** Start a default file box and return to the given process number InsideSender I'm out.close () The catalogue is here.out/tmp/. */
export async function openInsideSender(root: string): Promise<InsideRun> {
  const workspace = tempDir('st113-ws');
  const temp = tempDir('st113-tmp');
  const data = tempDir('st113-data');
  const home = tempDir('st113-home');
  const app = tempDir('st113-app');
  const servers: net.Server[] = [];
  const dirs = [workspace, temp, data, home, app];
  const close = async (): Promise<void> => {
    await closeServers(servers);
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  };
  try {
    const clock = new FakeClock();
    const pool = new ProxyPortPool({
      initial: 1, max: 2,
      open: async () => {
        const listening = await listenLoopback();
        servers.push(listening.server);
        return listening.port;
      },
    });
    await pool.open();
    const launcher = new HelperSandboxLauncher({
      helperPath: ensureRealHelper(root), dataDir: data, servicePid: process.pid, clock,
    });
    const support = await launcher.probe();
    const settings: ExecSettings = { denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false };
    const manifest = loadPlatform(root);
    const deps = {
      launcher, blobs: new MemoryBlobs(), clock, ids: new SeededIds({ seed: 13, clock }), manifest, tempRoot: temp,
      machine: { home, dataDir: data, appRoot: app },
      baseEnv: () => new Map([['PATH', path.dirname(process.execPath)]]),
      snapshotFile: () => undefined,
      policy: new SandboxPolicySource({
        manifest, machine: { home, dataDir: data, appRoot: app }, tempRoot: temp,
        settings: () => settings, support, broker: new ProxyNetBroker(pool, new ProxyRuns()),
      }),
    };
    const context: FsContext = {
      agentId: 'agt_1' as AgentId, rootTaskId: 'tsk_1' as TaskId, toolCallId: 'tcl_1' as ToolCallId, workspace,
      boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] },
    };
    const send = async (method: Method, pid: number): Promise<Awaited<ReturnType<InsideSender>>> => {
      const started = await startCommand(deps, { command: shellCommand(method, pid) }, context);
      const summary = await started.summary;
      await started.run.result;
      return interpretSend(method, `${summary.head}\n${summary.tail}`);
    };
    return { send, close };
  } catch (error) {
    await close();
    throw error;
  }
}
