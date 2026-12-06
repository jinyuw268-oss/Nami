// Real clocks, timers, safe random numbers and "starting the process of our service." It's the only real time in the shell, real random numbers.child_process The documents,
// The rest of the code is passed.deps.ts (a) The interface is injected into the interface (or the interface)CR-08;This document is to tools/check/allow/injected.json Registration exemption.
// Do not do: do not spell the line (order by order)launch.ts It's...serviceLaunchSpec Give) without touching the environment variable (env For original spec.env).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Clock, SecureRandom, ServiceLauncher, ServiceProcess, Timers, TimerId } from './deps.js';

export const realClock: Clock = { now: () => Date.now() };

export function createRealTimers(): Timers {
  let next = 1;
  const live = new Map<TimerId, NodeJS.Timeout>();
  return {
    set(fn, ms) {
      const id = next;
      next += 1;
      live.set(id, setTimeout(() => {
        live.delete(id);
        fn();
      }, ms));
      return id;
    },
    clear(id) {
      const timer = live.get(id);
      if (timer === undefined) return;
      clearTimeout(timer);
      live.delete(id);
    },
  };
}

export const realRandom: SecureRandom = { bytes: (count) => new Uint8Array(randomBytes(count)) };

export const realLauncher: ServiceLauncher = {
  launch(spec, handlers): ServiceProcess {
    // spawn No, I'm fine.fork: fork I'll open one more between my father and my son.IPC Channels(08 I'm sorry 9.3 Section).
    const child = spawn(spec.program, [...spec.args], { env: { ...spec.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (text: string) => handlers.onStdout(text));
    child.stderr.on('data', (text: string) => handlers.onStderr(text));
    // The subprocess triggers the standard input writing to it when it exits first.EPIPE;writing failure by writeLine The return value tells the caller that it does not turn into an unprocessed error.
    child.stdin.on('error', () => {
      // Expected failure: the service has been withdrawn and the pipeline has been broken; the exit itself is due close Incident report.
    });
    child.on('error', (error: NodeJS.ErrnoException) => handlers.onError(error.code ?? '起不来'));
    child.on('close', (code, signal) => handlers.onExit({ code, signal }));
    return {
      pid: child.pid,
      writeLine(line) {
        if (!child.stdin.writable) return false;
        child.stdin.write(`${line}\n`);
        return true;
      },
      kill(signal) {
        child.kill(signal);
      },
    };
  },
};
