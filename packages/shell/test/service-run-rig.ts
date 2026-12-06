// ServiceRun Test kit: one has been tested start And the operation plus it's fake, fake clocks, memory logs, and the events that come in.
import type { ComponentsReport, OwnerConfirmRequest } from '@product/protocol';
import { serviceLaunchSpec } from '../src/launch.js';
import { ServiceRun, type PickFolderRequest, type ReadyInfo, type RunEvents } from '../src/service-run.js';
import { FakeLauncher, MemoryLog, TestTime, type FakeProcess } from './fakes.js';
export const BOOT = `lgc_${'B'.repeat(43)}`;
export const CODE = `lgc_${'C'.repeat(43)}`;

export interface Seen { ready: ReadyInfo[]; confirms: OwnerConfirmRequest[]; folders: PickFolderRequest[]; components: ComponentsReport[]; failed: string[] }

export function setup(): { run: ServiceRun; proc: FakeProcess; time: TestTime; log: MemoryLog; seen: Seen } {
  const time = new TestTime();
  const log = new MemoryLog();
  const launcher = new FakeLauncher();
  const seen: Seen = { ready: [], confirms: [], folders: [], components: [], failed: [] };
  const events: RunEvents = {
    onReady: (info) => seen.ready.push(info),
    onOwnerConfirm: (request) => seen.confirms.push(request),
    onPickFolder: (request) => seen.folders.push(request),
    onComponents: (report) => seen.components.push(report),
    onFailed: (code) => seen.failed.push(code),
    onEnd: () => undefined,
  };
  const spec = serviceLaunchSpec({ nodePath: '/n/node', servicePath: '/s/service.mjs', dataDir: '/d', platformManifestPath: '/p/platform.json', uiDir: '/u/ui', env: {} });
  const run = new ServiceRun({ clock: time, timers: time, launcher, log }, spec, BOOT, events);
  run.start();
  return { run, proc: launcher.last, time, log, seen };
}
