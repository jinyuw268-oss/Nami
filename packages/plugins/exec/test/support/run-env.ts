// Test assembly for command running: double starter, memory large pieces, fake clocks, working folders and system temporary directories are all in place out/tmp/Down (%1)CR-15).
import fs from 'node:fs';
import path from 'node:path';
import type { FsContext, SandboxPolicy } from '@product/contracts';
import type { AgentId, BlobRef, TaskId, ToolCallId } from '@product/protocol';
import { FakeClock, FakeSandboxLauncher, MemoryBlobs, SeededIds, type FakeLauncherOptions } from '@product/testkit';
import type { CommandRunDeps, PolicyRequest } from '../../src/command-run.js';
import { demoManifest, tempDir } from './fixtures.js';

export const POLICY: SandboxPolicy = { v: 1, read: { mode: 'all_except', deny: [] }, write: [], net: { mode: 'proxy', proxyPort: 4321, loopback: 'proxy_only' }, exec: { mode: 'any' } };

export interface RunEnv {
  deps: CommandRunDeps;
  launcher: FakeSandboxLauncher;
  clock: FakeClock;
  blobs: MemoryBlobs;
  workspace: string;
  tempRoot: string;
  policyRequests: PolicyRequest[];
  /** Network registration of the double: hosts Yes.hosts () To the host, ended Yes.end ( ) A few times.*/
  network: { hosts: string[]; ended: number };
  context(change?: { sandbox?: 'enforce' | 'none'; boundary?: FsContext['boundary'] }): FsContext;
  cleanup(): void;
}

export function runEnv(options: { launcher?: FakeLauncherOptions; snapshotFile?: string; base?: Record<string, string> } = {}): RunEnv {
  const workspaceDir = tempDir('run-ws');
  const tempRootDir = tempDir('run-tmp');
  const launcher = new FakeSandboxLauncher(options.launcher);
  const clock = new FakeClock();
  const blobs = new MemoryBlobs();
  const policyRequests: PolicyRequest[] = [];
  const network = { hosts: [] as string[], ended: 0 };
  const base = new Map(Object.entries(options.base ?? { PATH: 'bin-dir', KEEP_ME: 'yes' }));
  const deps: CommandRunDeps = {
    launcher, blobs, clock, ids: new SeededIds({ seed: 1, clock }), manifest: demoManifest, tempRoot: tempRootDir.dir,
    machine: { home: path.join(tempRootDir.dir, 'home'), dataDir: path.join(tempRootDir.dir, 'data'), appRoot: path.join(tempRootDir.dir, 'app') },
    baseEnv: () => base,
    snapshotFile: () => options.snapshotFile,
    policy: {
      policyFor: (request) => {
        policyRequests.push(request);
        return Promise.resolve({ policy: POLICY, proxyPort: 4321, net: { hosts: () => network.hosts, end: () => { network.ended += 1; } } });
      },
    },
  };
  return {
    deps, launcher, clock, blobs, workspace: workspaceDir.dir, tempRoot: tempRootDir.dir, policyRequests, network,
    context: (change = {}) => ({
      agentId: 'agt_1' as AgentId, rootTaskId: 'tsk_1' as TaskId, toolCallId: 'tcl_1' as ToolCallId, workspace: workspaceDir.dir,
      boundary: { mode: 'workspace_auto', sandbox: change.sandbox ?? 'enforce', extraWritable: [], extraReadable: [] },
      ...(change.boundary === undefined ? {} : { boundary: change.boundary }),
    }),
    cleanup: () => { workspaceDir.cleanup(); tempRootDir.cleanup(); },
  };
}

export async function readBlob(blobs: MemoryBlobs, ref: BlobRef): Promise<string> {
  const opened = await blobs.open(ref);
  if ('purged' in opened) return '<purged>';
  const parts: Buffer[] = [];
  for await (const part of opened) parts.push(Buffer.from(part));
  return Buffer.concat(parts).toString('utf8');
}

export function writeFile(workspace: string, relative: string, content: string): void {
  const target = path.join(workspace, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
