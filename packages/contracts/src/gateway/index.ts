// 本机接口（08）：位置 gateway 的契约 LocalApi，与内置实现内部用的认证接口。路由的请求与响应、Command、Query 在 protocol/api。
export type { LocalApi } from './local-api.js';
export type { AuthFailure, AuthService, ConnContext, DeviceRegistry, DeviceScope, PairingAuth, PairingService, Principal } from './auth.js';
export type { CommandOutcome, DomainRejection, GatewayHost, HostOutcome, UserActor } from './host.js';
