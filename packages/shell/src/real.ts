// 真实的时钟、定时器、安全随机数和“启动本机服务进程”。这是外壳里唯一碰真实时间、真实随机数、child_process 的文件，
// 其余代码都经 deps.ts 的接口注入（CR-08）；本文件要在 tools/check/allow/injected.json 登记豁免。
// 不做的事：不拼命令行（命令由 launch.ts 的 serviceLaunchSpec 给出）、不碰环境变量（env 原样用 spec.env）。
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
    // spawn，不用 fork：fork 会在父子之间多开一条 IPC 通道（08 第 9.3 节）。
    const child = spawn(spec.program, [...spec.args], { env: { ...spec.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (text: string) => handlers.onStdout(text));
    child.stderr.on('data', (text: string) => handlers.onStderr(text));
    // 子进程先退出时往它的标准输入写会触发 EPIPE；写失败由 writeLine 的返回值告诉调用方，这里不让它变成未处理的错误。
    child.stdin.on('error', () => {
      // 预期失败：本机服务已经退出，管道断了；退出本身由 close 事件报告。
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
