// 内核的通道模块：外壳与本机服务之间的管道（boot、握手、owner_confirm、pick_folder、start_helper 的转发、单独运行时终端里的 login、stop；08 第 9.2 节）。归 A2（分工计划第 13.6 节）。
export { BootGate, type BootFailureReason, type BootOutcome } from './boot.js';
export { Channel, type ChannelHandlers, type ChannelOptions, type ChannelProblem } from './channel.js';
export {
  Dialogs, type ConfirmOutcome, type DialogsOptions, type FolderPicked, type OwnerConfirmAsk, type PickFolderOptions, type PickOutcome,
} from './dialogs.js';
export { HelperRequests, type HelperOutcome, type HelperRequestsOptions, type HelperStarted } from './helper.js';
export { LineSplitter, MAX_LINE_CHARS, type LineItem } from './lines.js';
export { loginUrl, StartupWriter, type ReadyInfo, type StartupOptions } from './startup.js';
