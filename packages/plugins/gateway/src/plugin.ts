// Inline Plugins builtin.gateway (02 Section 5.1; 08 Section 1.2): createGateway Load gateway Location.
// head, subscribe (a) Take an execution record and enter a session event into the execution record; command, query And the component reports are given from assembly roots (how are the various fields integrated into assembly roots).
// start Only create objects; start listening by assembly rooting in all ready Later.LocalApi.start (02 Section 7.2, end of step 08 Section 9.1, step 3)
import type { BuiltinPlugin, Clock, GatewayHost, IdGenerator, Journal, LocalApi, Logger, SecretRedactor } from '@product/contracts';
import type { ComponentsReport, JsonValue } from '@product/protocol';
import type { DeviceTokens } from './auth/desktop.js';
import type { SecureRandom } from './auth/tokens.js';
import { createGateway } from './gateway.js';

export interface GatewayPluginOptions {
  readonly version: string;
  readonly projectionVersion: string;
  readonly port?: number;
  /** Page directory, start parameters --ui-dir (08 I'm sorry 9.3 Section). */
  readonly uiDir?: string;
  /** (b) the kernel ' s component report based on actual assembly (02 § 9.2), hello Bring it out.*/
  components(): ComponentsReport;
  readonly query: GatewayHost['query'];
  readonly command: GatewayHost['command'];
  /** Device tokens are matched (phase 7); default is not valid.*/
  readonly devices?: DeviceTokens;
  readonly warnings?: () => 'data_dir_permissions'[];
}

/** (a) The types of interfaces used in the context of the plugin; journal The one with the right box.PluginContext.slot ('journal')). */
export interface GatewayContext {
  readonly journal: Pick<Journal, 'append' | 'head' | 'subscribe' | 'blobs'>;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly secureRandom: SecureRandom;
  readonly log: Logger;
  /** Key Library Location (Pilot)ctx.slot ('secrets' ') ') ') '), 'that you were asked to check the text. 'Plugin requires- Yes, sir.secrets. */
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
      // void: Session events do not block requests; execution of the record when not included is suspended if the writing fails (01 Section 6.5), only one line is recorded here.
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
