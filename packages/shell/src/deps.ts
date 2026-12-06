// The shell can inject dependence.CR-08: packages/Inner time, waiting, random numbers can only be injected; real realization is in the entry file (starting at the time of assembly),
// Tested for fake.ServiceLauncher It's the stitch of the "Start the Service" step: the rest of the shell is not touched.child_process.
export type TimerId = number;

export interface Clock { now(): number }
export interface Timers {
  set(fn: () => void, ms: number): TimerId;
  clear(id: TimerId): void;
}
/** Password random number (starting password); not replayable pseudo-random.*/
export interface SecureRandom { bytes(count: number): Uint8Array }

export interface LaunchSpec {
  program: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}
export interface ExitInfo { code: number | null; signal: string | null }

/** Three conduits for subprocesses and these echoes of exit events to the shell; standard input by ServiceProcess.writeLine Write.*/
export interface ProcessHandlers {
  onStdout(text: string): void;
  onStderr(text: string): void;
  onExit(info: ExitInfo): void;
  /** Can't get up (no program, no permission): message Just write the reason, not the parameters.*/
  onError(message: string): void;
}
export interface ServiceProcess {
  readonly pid: number | undefined;
  /** Write a line to standard input (adding lines); standard input closed back false. */
  writeLine(line: string): boolean;
  kill(signal: 'SIGTERM' | 'SIGKILL'): void;
}
export interface ServiceLauncher { launch(spec: LaunchSpec, handlers: ProcessHandlers): ServiceProcess }

/** Shell log: Caller guarantees no password, log in to address,`ready`Leave the whole line to it (11 Section 9.6); achieve another dissensitization.*/
export interface ShellLog {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
