// Implementation of environmental interfaces (06, 06b).ComputerId, SessionEndReason, ResolvedPath, HelperCommand, PermissionKind..and is embedded in the event data or platform list.protocol.
export type {
  DenialRecord, ExecBoundary, LaunchRequest, Loopback, PathPattern, PathRule, RunExit, RunResult, SandboxedProcess, SandboxLauncher, SandboxPolicy,
  SandboxSetupError, SandboxSetupErrorCode, ScratchAdmin,
} from './sandbox.js';
export type { LaunchSpec, SandboxSupport, StartedMarker, WatchedDenial, WatchLifecycle, WrapperResult } from './wrapper.js';
export type {
  ActionContext, Computer, ComputerDescriptor, ComputerEnvironment, ComputerHealth, ComputerProvider, ComputerSession, ExecToolErrorCode,
  ForwardedInput, VoidReport,
} from './computer.js';
export type { CommandRun, CommandSpec, FsCapability, FsContext, FsOp, FsOpResult } from './fs.js';
export type { BrowserAction, BrowserActionResult, BrowserCapability, BrowserSession, PageSignals, PageSnapshot } from './browser.js';
export type {
  DesktopAction, DesktopActionResult, DesktopCapability, DesktopLease, DesktopObservation, DesktopSession, Modifier, Rect,
} from './desktop.js';
export type {
  CaptureResult, DisplayInfo, Guard, HelloArgs, HelloResult, HelperArgs, HelperClient, HelperCommandMap, HelperConnection, HelperError,
  HelperErrorCode, HelperLogLine, HelperMessage, HelperResult, HelperTransport, ImagePoint, InputBase, InputResult, PermissionReport,
  PermissionState, WindowInfo,
} from './helper.js';
