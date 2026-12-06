// The exit code for this machine service process (08 Section 9.5 exit list).
// and `JOURNAL_WRITE_FAILED`(74, in handshake.ts) At the same location: the entrance to the service (K) with it, exit, shell ()H I'm not sure if I'm going to be able to do this.
// Both sides are drawn from here, not a single number.
import { JOURNAL_WRITE_FAILED, type FailedCode } from './handshake.js';

/**
 * This service only uses these four exit codes:
 * ok 0: Normal exit (received)stop, SIGTERM, or enter when running alone stop);
 * failed 1: Other startup failure (handshake failure, kernel refusal to start; pipeline failure)failed The code is...internal or bad_arguments (ii) Unattended handshake failure code;
 * badArguments 2: Wrong start-up parameter (bad_arguments);
 * writeFailed 74: Implementation record failed to be written (in English)journal_write_failed- I'll borrow it.sysexits It's...EX_IOERR).
 */
export const SERVICE_EXIT = Object.freeze({ ok: 0, failed: 1, badArguments: 2, writeFailed: JOURNAL_WRITE_FAILED.exitCode } as const);

/**
 * Four types of shell divided by exit code (08 Section 9.5):
 * normal (0): No restart;
 * start_failed (1,2): Counting for one start failure, avoiding restart and replaying five consecutive times, after "restarting/ exiting";
 * write_failed (74): "Renewed/ Quit" without avoiding re-entry;
 * unexpected: the rest of the code, and the signal's ending without exit code (null)..and then exit by accident and avoid restarting.
 * - It's not in the shell.stop It's not surprising, it's the shell's own judgment. It's just the "exit code belongs to."
 */
export type ServiceExitKind = 'normal' | 'start_failed' | 'write_failed' | 'unexpected';

export function classifyServiceExit(code: number | null): ServiceExitKind {
  switch (code) {
    case SERVICE_EXIT.ok: return 'normal';
    case SERVICE_EXIT.failed:
    case SERVICE_EXIT.badArguments: return 'start_failed';
    case SERVICE_EXIT.writeFailed: return 'write_failed';
    default: return 'unexpected';
  }
}

/** On the pipe.`failed`, and the number corresponding to the exit code: bad_arguments Yes, two.journal_write_failed Yes, 74, the rest is 1 (08 Section 9.5).*/
export function serviceExitCodeFor(code: FailedCode): number {
  switch (code) {
    case 'bad_arguments': return SERVICE_EXIT.badArguments;
    case JOURNAL_WRITE_FAILED.code: return SERVICE_EXIT.writeFailed;
    default: return SERVICE_EXIT.failed;
  }
}
