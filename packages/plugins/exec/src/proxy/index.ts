// 过滤代理（06 第 4.3 节）：沙箱里的命令联网的唯一出口。F3 线做的 P1-20 的这一小块（分工计划第 13.1 节）。
// 装配处用法：EgressProxy 收连接、判定、转发；ProxyPortPool 分每个（Agent、根任务）一个专用端口；ProxyRuns 记每个主体此刻在跑的运行和各自联网过的主机；
// “这条连接是哪次运行的”由装配处注入（IdentifyConnection），例如 pool.whoHas(origin.localPort) 配 runs.ownerOf。
export { EgressProxy } from './egress-proxy.js';
export { ProxyPortPool, type AcquireResult, type PortHolder, type PortPoolOptions } from './port-pool.js';
export { ProxyRuns, type RunHandle, type RunStart } from './runs.js';
export type { HeldInfo } from './hold.js';
export type {
  ConnectionOrigin, EgressProxyDeps, HostResolver, IdentifyConnection, ProxyOwner, ProxyPolicy, ProxyRun,
} from './types.js';
