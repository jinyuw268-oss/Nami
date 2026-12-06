// Starts the handshake's extraction form and time frame (Section 9.1, 9.2, 9.4, 9.5). The message on the conduit itself is in the messages.ts.
// The outer shell and the kernel tunnel module are taken from here, and not one copy is written: the value is set at 08, and it's changed to 08.

/** For the start-up phase, see section 9.1, step 2 (02 Section 7.2).*/
export const STARTING_PHASES = Object.freeze(['opening_journal', 'assembling', 'recovering', 'listening'] as const);
export type StartingPhase = (typeof STARTING_PHASES)[number];

/** The code of failure in handshake;`journal_write_failed`It's allowed in ready Later (Section 9.5).*/
export const HANDSHAKE_FAILURES = Object.freeze(
  ['bad_arguments', 'boot_secret_missing', 'data_dir_locked', 'journal_unavailable', 'port_unavailable', 'assembly_invalid', 'internal'] as const,
);
export type HandshakeFailure = (typeof HANDSHAKE_FAILURES)[number];

/**
 * Writing failure stops (01 Section 6.5, 08 Section 9.5): this service exits with this exit code and before exits, as much as possible `failed`(Classing)`code`);
 * The shell is by exit code or this line of work.`failed`Recognize it, not automatically restart it. The shell is not dependent.journal, so put it here; take value for loan sysexits It's...EX_IOERR.
 */
export const JOURNAL_WRITE_FAILED = Object.freeze({ code: 'journal_write_failed', exitCode: 74 } as const);
export type FailedCode = HandshakeFailure | typeof JOURNAL_WRITE_FAILED.code;

export type RunMode = 'desktop' | 'standalone';
export type PipeStopReason = 'user' | 'shell' | 'signal';
export type LoginCodeHolder = 'window' | 'shell';

/** `boot`It has to be the first line of standard input.`boot_secret_missing`Withdrawal (Section 9.2).*/
export const BOOT_TIMEOUT_MS = 5000;
/** `starting`No new lines have been in place for more than this long, the shell is presumed dead and the process is over.*/
export const STARTING_STALL_MS = 30000;
/** After the standard input in desktop mode is closed (the shell is gone), the service waits so long before the service exits with grace (08 Section 9.3).*/
export const STDIN_CLOSED_EXIT_MS = 5000;
/** Start password from `ready`Effective seconds at once (08 Section 9.1 4 Steps).*/
export const BOOT_LOGIN_CODE_TTL_SEC = 120;
/** `mint_login_code`No, I don't.`ttlSec`the default number of seconds of time (08 Section 9.2).*/
export const MINT_LOGIN_CODE_DEFAULT_TTL_SEC = 60;
/** Service the number of valid seconds for the first login that you found on a single run-time (08 Section 9.4: 10 minutes).*/
export const STANDALONE_LOGIN_CODE_TTL_SEC = 600;
/** `stop`No, I don't.`graceMs`time grace period (08 Section 9.5: Default 10 seconds).*/
export const STOP_DEFAULT_GRACE_MS = 10000;

/**
 * Route A"Auxiliary proceedings are initiated" (08 Section 9.2)start_helper ↔ helper_started: Authorized experiments X0-02 Until the conclusion is reached, the shell returns.
 * `ok:false`,`error`That's the word; the service recognizes "not supporting" on that basis, separate from the real start failure.
 */
export const HELPER_UNSUPPORTED_ERROR = 'unsupported';

/**
 * Select how long to hang folder:`dialog.pickFolder`Requesting to hang for so long, kernel and other shell returns.`folder_picked`It's just so long.
 * (08 Section 6.4)
*/
export const PICK_FOLDER_HOLD_MS = 300_000;
