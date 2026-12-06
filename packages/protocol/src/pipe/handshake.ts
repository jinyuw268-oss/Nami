// 启动握手的取值表与时限（08 第 9.1、9.2、9.4、9.5 节）。管道上的消息本身在 messages.ts。
// 外壳和内核的通道模块都从这里取，不各写一份：数值是 08 定的，改它要改 08。

/** 启动阶段，先后顺序见 08 第 9.1 节第 2 步（02 第 7.2 节）。 */
export const STARTING_PHASES = Object.freeze(['opening_journal', 'assembling', 'recovering', 'listening'] as const);
export type StartingPhase = (typeof STARTING_PHASES)[number];

/** 握手失败的码；`journal_write_failed` 另算，它允许在 ready 之后出现（08 第 9.5 节）。 */
export const HANDSHAKE_FAILURES = Object.freeze(
  ['bad_arguments', 'boot_secret_missing', 'data_dir_locked', 'journal_unavailable', 'port_unavailable', 'assembly_invalid', 'internal'] as const,
);
export type HandshakeFailure = (typeof HANDSHAKE_FAILURES)[number];

/**
 * 写入失败即停（01 第 6.5 节，08 第 9.5 节）：本机服务以这个退出码退出，退出前尽量发 `failed`（码为 `code`）；
 * 外壳靠退出码或这行 `failed` 认出它，不自动重启。外壳依赖不到 journal，所以放在这里；取值借用 sysexits 的 EX_IOERR。
 */
export const JOURNAL_WRITE_FAILED = Object.freeze({ code: 'journal_write_failed', exitCode: 74 } as const);
export type FailedCode = HandshakeFailure | typeof JOURNAL_WRITE_FAILED.code;

export type RunMode = 'desktop' | 'standalone';
export type PipeStopReason = 'user' | 'shell' | 'signal';
export type LoginCodeHolder = 'window' | 'shell';

/** `boot` 必须是标准输入的第一行，这么久没收到，服务以 `boot_secret_missing` 退出（08 第 9.2 节）。 */
export const BOOT_TIMEOUT_MS = 5000;
/** `starting` 之间超过这么久没有任何新行，外壳判定卡死并结束进程（08 第 9.2 节）。 */
export const STARTING_STALL_MS = 30000;
/** 桌面模式下标准输入被关闭（外壳不在了）后，服务优雅退出前等这么久（08 第 9.3 节）。 */
export const STDIN_CLOSED_EXIT_MS = 5000;
/** 启动口令自 `ready` 起一次有效的秒数（08 第 9.1 节第 4 步）。 */
export const BOOT_LOGIN_CODE_TTL_SEC = 120;
/** `mint_login_code` 不带 `ttlSec` 时的默认秒数（08 第 9.2 节）。 */
export const MINT_LOGIN_CODE_DEFAULT_TTL_SEC = 60;
/** 单独运行时服务自己铸造的第一个登录码的有效秒数（08 第 9.4 节：10 分钟）。 */
export const STANDALONE_LOGIN_CODE_TTL_SEC = 600;
/** `stop` 不带 `graceMs` 时的宽限期（08 第 9.5 节：默认 10 秒）。 */
export const STOP_DEFAULT_GRACE_MS = 10000;

/**
 * 路线 A′ 的辅助程序启动（08 第 9.2 节 start_helper ↔ helper_started）：授权实验 X0-02 有结论之前，外壳一律回
 * `ok:false`，`error` 就是这个字；服务据此认出“不支持”，和真的启动失败分开。
 */
export const HELPER_UNSUPPORTED_ERROR = 'unsupported';

/**
 * 选文件夹最长挂多久：网关的 `dialog.pickFolder` 请求挂起这么久、内核等外壳回 `folder_picked` 也只等这么久，到点按取消
 * （08 第 6.4 节）。
*/
export const PICK_FOLDER_HOLD_MS = 300_000;
