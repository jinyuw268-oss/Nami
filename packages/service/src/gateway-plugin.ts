// 内置插件 builtin.gateway（02 第 5.1 节；08 第 1.2 节）：经 @product/gateway 的 gatewayFromContext 装进 gateway 位置。
// 不直接用 G 的 gatewayPlugin：宿主路由（./host/）要读执行记录（snapshot.get、events.list），执行记录只在插件上下文里拿得到。
// 领域位置、服务信息、组件报告由装配根按请求给；页面目录是启动参数 --ui-dir（08 第 9.3 节）。
// 密钥库交给本机接口：带用户自由文字的命令里含密钥就回 422 secret_in_text（ST-1.5）。
// start 只建对象；开始监听由装配根在全部 ready 之后调 LocalApi.start，拿端口写 ready（02 第 7.2 节末步，08 第 9.1 节第 3 步）。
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
