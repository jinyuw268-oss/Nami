// client External type (08 Section 10). The "tentative" mark is the document's gap. See docs/04-Implementation plan 2026-11-11-P1-23-The interface protocol with the client.md The gap section.
import type {
  CommandId, CommandMap, CommandResult, EpochMs, LiveChannel, QueryMap, Seq, Snapshot, StreamFrame, StreamTransport, UnauthenticatedReason, UserAttachmentInput, Whoami,
} from '@product/protocol';

/** Desktop Window sessionStorage Cell phone.localStorage, test memory.*/
export interface CredentialStore { get(): string | null; set(token: string): void; clear(): void }

/** Timer only passes it (CR-08); test a false clock with manual propulsion.*/
export interface ClientClock { now(): EpochMs; setTimeout(fn: () => void, ms: number): number; clearTimeout(handle: number): void }

export interface ApiClientOptions {
  baseUrl?: string;
  credentials: CredentialStore;
  clock: ClientClock;
  fetch?: typeof fetch;
  newCommandId?: () => CommandId;
  /** Provisional: 20% each of the "plus and minus" and self-generated command numbers are to be used in random numbers, and Section 10 is not given to random sources.
   * You don't have to shake it, you have to give it to me.newCommandId. */
  random?: { next(): number };
}

export type ConnectionState =
  | { kind: 'connecting' } | { kind: 'catching_up'; from: Seq } | { kind: 'live' }
  | { kind: 'disconnected'; since: EpochMs; lastFrameAt?: EpochMs; attempt: number }
  | { kind: 'unauthorized'; reason: UnauthenticatedReason }
  /** 08 D-17: Non-renewable 403 (Leave)bad_host, bad_origin, credential_not_allowed_here, phone_images_disabled (iii) the automatic reconnection is no longer available;
 * To start over by the caller openStream or bootstrap.*/
  | { kind: 'rejected'; status: 403; code: string; message: string }
  | { kind: 'resyncing'; reason: 'too_far_behind' | 'projection_changed' | 'segment_removed' | 'cursor_ahead' };

export interface StreamHandle {
  state(): ConnectionState;
  onState(fn: (state: ConnectionState) => void): () => void;
  onFrame(fn: (frame: StreamFrame) => void): () => void;     // event Frame by serial number, no repetition
  subscribeLive(channels: LiveChannel[]): Promise<void>;
  /** 08 Section 8.4 Article 4 "Set your way back to the front desk" (Section 10 was not sent to the exit, the architect ordered): The interface is in visibilitychange When you get back to the front desk, you'll be in the middle of the night.
   * When you lose the byte in 3 seconds, you're going to be back in line. You're going back in line.*/
  wake(): void;
  close(): void;
}

/** Provisional: Redirecting to interface for new snapshots (07 Section 12.1 "New snapshots restored"), 08 Section 10 StreamHandle There's no exit.*/
export interface BootstrapStream extends StreamHandle {
  onSnapshot(fn: (snapshot: Snapshot) => void): () => void;
}

export interface OpenStreamOptions { after: Seq; transport?: 'auto' | StreamTransport }

export interface ApiClient {
  login(loginCode: string): Promise<void>;                    // Change desktop session, token in.credentials
  pair(code: string, deviceName: string): Promise<{ computerName: string }>;
  whoami(): Promise<Whoami>;
  query<N extends keyof QueryMap>(name: N, params: QueryMap[N]['params']): Promise<QueryMap[N]['result']>;
  command<N extends keyof CommandMap>(name: N, params: CommandMap[N]['params'], opts?: { commandId?: CommandId }): Promise<CommandResult<CommandMap[N]['result']>>;
  fetchBytes(path: string): Promise<{ bytes: Uint8Array; contentType: string }>;   // blob, header file: byte with proof
  uploadAttachment(bytes: Uint8Array, name: string): Promise<UserAttachmentInput>;   // 08 Section 6.8: original bytes, 120 seconds
  openStream(opts: OpenStreamOptions): StreamHandle;
  bootstrap(): Promise<{ snapshot: Snapshot; stream: BootstrapStream }>;   // Get a snapshot. Run from its serial number. Copy that.resync Autorecover and hand over resync Frame
}
