// 内置插件 builtin.gateway（02 第 5.1 节；08 第 1.2 节）：把 createGateway 装进 gateway 位置。
// head、subscribe 取执行记录，会话事件写进执行记录；command、query 和组件报告由装配根给（各领域怎么接归装配根）。
// start 只建对象；开始监听由装配根在全部 ready 之后调 LocalApi.start（02 第 7.2 节末步，08 第 9.1 节第 3 步）。
import type { BuiltinPlugin, Clock, GatewayHost, IdGenerator, Journal, LocalApi, Logger, SecretRedactor } from '@product/contracts';
import type { ComponentsReport, JsonValue } from '@product/protocol';
import type { DeviceTokens } from './auth/desktop.js';
import type { SecureRandom } from './auth/tokens.js';
import { createGateway } from './gateway.js';

export interface GatewayPluginOptions {
  readonly version: string;
  readonly projectionVersion: string;
  readonly port?: number;
  /** 页面目录，启动参数 --ui-dir（08 第 9.3 节）。 */
  readonly uiDir?: string;
  /** 内核按实际装配算出的组件报告（02 第 9.2 节），hello 带出。 */
  components(): ComponentsReport;
  readonly query: GatewayHost['query'];
  readonly command: GatewayHost['command'];
  /** 设备令牌要等配对（阶段 7）；缺省一律无效。 */
  readonly devices?: DeviceTokens;
  readonly warnings?: () => 'data_dir_permissions'[];
}

/** 插件上下文里本机接口用到的几样；journal 是盖好本插件章的那一面（PluginContext.slot('journal')）。 */
export interface GatewayContext {
  readonly journal: Pick<Journal, 'append' | 'head' | 'subscribe' | 'blobs'>;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly secureRandom: SecureRandom;
  readonly log: Logger;
  /** 密钥库位置（ctx.slot('secrets')）；给了才查你写的文字（08 第 1.1 节第 8 步）。插件的 requires 里要有 secrets。 */
  readonly secrets?: Pick<SecretRedactor, 'check'>;
}

const NO_DEVICES: DeviceTokens = { verify: () => ({ fail: 'invalid' }) };

export function gatewayFromContext(cx: GatewayContext, opts: GatewayPluginOptions): LocalApi {
  const host: GatewayHost = {
    query: opts.query,
    command: opts.command,
    head: () => cx.journal.head(),
    subscribe: (afterSeq, sink) => cx.journal.subscribe(afterSeq, sink),
    components: () => opts.components(),
  };
  return createGateway({
    clock: cx.clock, ids: cx.ids, secureRandom: cx.secureRandom, host, log: cx.log, projectionVersion: opts.projectionVersion,
    record: {
      // void：会话事件不挡请求；写不进去时执行记录自己按写入失败即停处理（01 第 6.5 节），这里只记一行。
      record: (draft) => { void cx.journal.append([draft]).catch((error: unknown) => { cx.log.error('会话事件没写进执行记录', { type: draft.type, message: messageOf(error) }); }); },
    },
    settings: { append: (drafts) => cx.journal.append(drafts) },
    blobs: cx.journal.blobs,
    devices: opts.devices ?? NO_DEVICES,
    ...(opts.port === undefined ? {} : { port: opts.port }),
    ...(opts.uiDir === undefined ? {} : { uiDir: opts.uiDir }),
    ...(opts.warnings === undefined ? {} : { warnings: opts.warnings }),
    ...(cx.secrets === undefined ? {} : { secrets: cx.secrets }),
  });
}

export function gatewayPlugin(opts: GatewayPluginOptions): BuiltinPlugin {
  return {
    manifest: {
      manifestVersion: 1, id: 'builtin.gateway', version: opts.version, name: '本机接口',
      description: '回环地址上的 HTTP 接口与推送：登录、会话、查询、命令、界面页面', engines: { host: '^1.0', protocol: [1] },
      requires: ['journal'], contributes: [{ kind: 'slot', slot: 'gateway', version: 1 }], capabilities: [],
    },
    async start(ctx) {
      const api = gatewayFromContext({ journal: ctx.slot('journal'), clock: ctx.clock, ids: ctx.ids, secureRandom: ctx.secureRandom, log: ctx.log }, opts);
      if (!ctx.provide('gateway', api)) ctx.log.info('gateway 位置已绑给别的插件，内置本机接口不担任');
    },
  };
}

function messageOf(error: unknown): JsonValue {
  return error instanceof Error ? error.message : String(error);
}
