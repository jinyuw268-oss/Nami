// 内置的本机接口（位置 gateway 的担任者）：LocalApi 的四个方法（08 第 1.2 节、9.2 节）。start 时才建回环监听器，
// 认证、限流、幂等表跟着这个实例走；局域网监听器是阶段 7 的事。
import type { BlobStore, Clock, GatewayHost, IdGenerator, LocalApi, Logger, SecretRedactor } from '@product/contracts';
import { API_VERSION, type ApiAuthRejectedData, type JsonValue } from '@product/protocol';
import { DesktopAuth, type DeviceTokens, type GatewayRecorder } from './auth/desktop.js';
import type { SecureRandom } from './auth/tokens.js';
import { loopbackHosts } from './guard/hosts.js';
import { RateLimiter } from './guard/rate.js';
import { Dispatcher } from './http/dispatch.js';
import { IdempotencyTable, rebuildIdempotency } from './http/idempotency.js';
import { Pages } from './http/pages.js';
import { SettingsWriter, type SettingsJournal } from './http/settings.js';
import { UserTextGuard } from './http/user-text.js';
import { AccessLog, emitAuthRejected } from './server/access-log.js';
import { dataDirWarnings } from './server/data-dir.js';
import { listenLoopback, type Listening } from './server/listener.js';
import { MinuteBatch } from './server/minute-batch.js';
import { StreamHub } from './stream/hub.js';
import { PollHub } from './stream/poll.js';

export interface GatewayDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly secureRandom: SecureRandom;
  readonly host: GatewayHost;
  readonly record: GatewayRecorder;
  readonly devices: DeviceTokens;
  readonly log: Logger;
  /** hello.projectionVersion。 */
  readonly projectionVersion: string;
  /** 缺省由系统分配空闲端口。 */
  readonly port?: number;
  /** hello.warnings；缺省由 start 时查数据目录权限得出（08 第 8.3 节第 1 步，server/data-dir.ts）。 */
  readonly warnings?: () => 'data_dir_permissions'[];
  /** 页面目录，启动参数 --ui-dir（08 第 9.3 节）；static.get 只读这里。没给时 static.get 回 501。 */
  readonly uiDir?: string;
  /** 1.1 第 8 步查你写的文字用的 SecretRedactor（密钥库位置）；没给时不查。 */
  readonly secrets?: Pick<SecretRedactor, 'check'>;
  /** settings.set 写 settings.changed 用；没给时 settings.set 回 501。 */
  readonly settings?: SettingsJournal;
  /** attachment.upload 存大块内容（08 第 6.8 节）；没给时上传回 501。 */
  readonly blobs?: Pick<BlobStore, 'put'>;
}

export const GATEWAY_DEFAULTS = Object.freeze({
  loginCodeTtlSec: 60,     // 9.2 的 mint_login_code
  stopGraceMs: 2000,       // stop 不带 graceMs 时
});

const ERROR_ID_BYTES = 6;

export function createGateway(deps: GatewayDeps): LocalApi {
  const auth = new DesktopAuth({ clock: deps.clock, random: deps.secureRandom, ids: deps.ids, record: deps.record, devices: deps.devices });
  const errorId = (): string => `err_${Buffer.from(deps.secureRandom.bytes(ERROR_ID_BYTES)).toString('hex')}`;
  const merged = new MinuteBatch<Readonly<Record<string, JsonValue>>>(deps.clock, (entries, windowStart) => {
    for (const { value, count } of entries) deps.log.info('access', { ...value, count, windowStart });
  });
  const rejections = new MinuteBatch<Omit<ApiAuthRejectedData, 'count'>>(deps.clock, (entries) => emitAuthRejected(deps.record, entries));
  const access = new AccessLog({ log: deps.log, record: deps.record, merged, rejections });
  const userText = deps.secrets === undefined ? undefined : new UserTextGuard({ secrets: deps.secrets, clock: deps.clock, record: deps.record });
  let listening: Listening | undefined;
  return {
    async start(req) {
      if (listening !== undefined) throw new Error('本机接口已经启动');
      let port = deps.port ?? 0;
      const idempotency = new IdempotencyTable(deps.clock);
      await rebuildIdempotency(deps.host, idempotency, deps.clock);
      const dispatcher = new Dispatcher({
        clock: deps.clock, auth, host: deps.host, limiter: new RateLimiter(), idempotency, errorId,
        hosts: (listener) => (listener === 'loopback' ? loopbackHosts(port) : []),
        ...(deps.uiDir === undefined ? {} : { pages: new Pages({ dir: deps.uiDir }) }),
        ...(userText === undefined ? {} : { userText }),
        ...(deps.settings === undefined ? {} : { settings: new SettingsWriter(deps.settings) }),
        ...(deps.blobs === undefined ? {} : { blobs: deps.blobs }),
      });
      const found = deps.warnings === undefined ? dataDirWarnings(req.dataDir) : [];
      const warnings = deps.warnings ?? (() => found);
      const streams = new StreamHub({ clock: deps.clock, host: deps.host, auth, ids: deps.ids, projectionVersion: deps.projectionVersion, warnings });
      const polls = new PollHub({ clock: deps.clock, host: deps.host, ids: deps.ids, projectionVersion: deps.projectionVersion, warnings });
      listening = await listenLoopback({ dispatcher, streams, polls, access, auth, clock: deps.clock, log: deps.log, errorId, ...(deps.port === undefined ? {} : { port: deps.port }) });
      port = listening.port;
      deps.log.info('本机接口开始监听', { port });
      return { apiVersion: API_VERSION, port };
    },
    async registerBootSecret(secret) {
      auth.registerBootSecret(secret);
    },
    async mintLoginCode(req) {
      return auth.mintLoginCode(req.holder ?? 'window', (req.ttlSec ?? GATEWAY_DEFAULTS.loginCodeTtlSec) * 1000);
    },
    async stop(req) {
      const current = listening;
      listening = undefined;
      await current?.close(req.graceMs ?? GATEWAY_DEFAULTS.stopGraceMs);
      auth.endAll();
      merged.flush();
      rejections.flush();
      userText?.flush();
      deps.log.info('本机接口已停止', { reason: req.reason });
    },
  };
}
