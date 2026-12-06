// Inline Plugins builtin.gateway (02 Section 5.1; 08 Section 1.2): Pass @product/gateway It's...gatewayFromContext Load gateway Location.
// It's not working.G It's...gatewayPlugin Host route(s) (./host/) To read the execution record (snapshot.get, events.list) The execution record is only available in the context of the plugin.
// Field location, service information, component report is provided by assembly root as requested; the page directory is the start parameter --ui-dir (08 I'm sorry 9.3 Section).
// Key library to this interface: key in command with user-free text back 422.secret_in_text (ST-1.5).
// start Only create objects; start listening by assembly rooting in all ready Later.LocalApi.start Take the port.ready (02 Section 7.2, end of step 08 Section 9.1, step 3)
import type { BuiltinPlugin } from '@product/contracts';
import { gatewayFromContext } from '@product/gateway';
import { createHost, type HostWiring } from './host/host.js';

export interface GatewayPluginOptions {
  version: string;
  projectionVersion: string;
  port?: number;
  uiDir?: string;
  host: HostWiring;
}

export function gatewayPlugin(opts: GatewayPluginOptions): BuiltinPlugin {
  return {
    manifest: {
      manifestVersion: 1, id: 'builtin.gateway', version: opts.version, name: '本机接口',
      description: '回环地址上的 HTTP 接口与推送：登录、会话、查询、命令、界面页面', engines: { host: '^1.0', protocol: [1] },
      requires: ['journal', 'secrets'], contributes: [{ kind: 'slot', slot: 'gateway', version: 1 }], capabilities: [],
    },
    async start(ctx) {
      const journal = ctx.slot('journal');
      const host = createHost(journal, opts.host);
      const api = gatewayFromContext({ journal, clock: ctx.clock, ids: ctx.ids, secureRandom: ctx.secureRandom, log: ctx.log, secrets: ctx.slot('secrets') }, {
        version: opts.version, projectionVersion: opts.projectionVersion, components: host.components, query: host.query, command: host.command,
        ...(opts.port === undefined ? {} : { port: opts.port }), ...(opts.uiDir === undefined ? {} : { uiDir: opts.uiDir }),
      });
      if (!ctx.provide('gateway', api)) ctx.log.info('gateway 位置已绑给别的插件，内置本机接口不担任');
    },
  };
}
