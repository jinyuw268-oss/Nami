// client 对外的类型（08 第 10 节）。标“暂定”的是文档的缺口，见 docs/04-实施计划/2026-11-11-P1-23-本机接口协议与客户端.md 的缺口一节。
import type {
  CommandId, CommandMap, CommandResult, EpochMs, LiveChannel, QueryMap, Seq, Snapshot, StreamFrame, StreamTransport, UnauthenticatedReason, UserAttachmentInput, Whoami,
} from '@product/protocol';

/** 桌面窗口用 sessionStorage，手机用 localStorage，测试用内存。 */
export interface CredentialStore { get(): string | null; set(token: string): void; clear(): void }

/** 定时器只经它（CR-08）；测试用手动推进的假时钟。 */
export interface ClientClock { now(): EpochMs; setTimeout(fn: () => void, ms: number): number; clearTimeout(handle: number): void }

export interface ApiClientOptions {
  baseUrl?: string;
  credentials: CredentialStore;
  clock: ClientClock;
  fetch?: typeof fetch;
  newCommandId?: () => CommandId;
  /** 暂定：重连退避的“各加减 20% 随机”（08 第 8.4 节）和自己生成命令编号要用随机数，08 第 10 节没给随机源。
   *  不给就不加抖动，这时必须给 newCommandId。 */
  random?: { next(): number };
}

export type ConnectionState =
  | { kind: 'connecting' } | { kind: 'catching_up'; from: Seq } | { kind: 'live' }
  | { kind: 'disconnected'; since: EpochMs; lastFrameAt?: EpochMs; attempt: number }
  | { kind: 'unauthorized'; reason: UnauthenticatedReason }
  /** 08 的 D-17：不可重试的 403（bad_host、bad_origin、credential_not_allowed_here、phone_images_disabled），不再自动重连；
 * 要重来由调用方重新 openStream 或 bootstrap。*/
  | { kind: 'rejected'; status: 403; code: string; message: string }
  | { kind: 'resyncing'; reason: 'too_far_behind' | 'projection_changed' | 'segment_removed' | 'cursor_ahead' };

export interface StreamHandle {
  state(): ConnectionState;
  onState(fn: (state: ConnectionState) => void): () => void;
  onFrame(fn: (frame: StreamFrame) => void): () => void;     // event 帧按序号、不重复
  subscribeLive(channels: LiveChannel[]): Promise<void>;
  /** 08 第 8.4 节第 4 条“回到前台立即检查”（第 10 节没给出口，架构师定的）：界面在 visibilitychange 回到前台时调。
   *  3 秒没收到字节就当断开、立刻重连；正在退避就不等了，立刻重连。 */
  wake(): void;
  close(): void;
}

/** 暂定：重新引导后要把新快照交给界面（07 第 12.1 节“新快照到了恢复”），08 第 10 节的 StreamHandle 没有这个出口。 */
export interface BootstrapStream extends StreamHandle {
  onSnapshot(fn: (snapshot: Snapshot) => void): () => void;
}

export interface OpenStreamOptions { after: Seq; transport?: 'auto' | StreamTransport }

export interface ApiClient {
  login(loginCode: string): Promise<void>;                    // 换桌面会话，令牌写进 credentials
  pair(code: string, deviceName: string): Promise<{ computerName: string }>;
  whoami(): Promise<Whoami>;
  query<N extends keyof QueryMap>(name: N, params: QueryMap[N]['params']): Promise<QueryMap[N]['result']>;
  command<N extends keyof CommandMap>(name: N, params: CommandMap[N]['params'], opts?: { commandId?: CommandId }): Promise<CommandResult<CommandMap[N]['result']>>;
  fetchBytes(path: string): Promise<{ bytes: Uint8Array; contentType: string }>;   // blob、头像文件：带凭据取字节
  uploadAttachment(bytes: Uint8Array, name: string): Promise<UserAttachmentInput>;   // 08 第 6.8 节：原始字节，120 秒
  openStream(opts: OpenStreamOptions): StreamHandle;
  bootstrap(): Promise<{ snapshot: Snapshot; stream: BootstrapStream }>;   // 取快照，从它的序号开流；收到 resync 自动重取并交出 resync 帧
}
