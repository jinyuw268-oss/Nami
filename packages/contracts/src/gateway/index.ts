// Inner interface (08): Location gateway The contract.LocalApi, internalizing the authentication interface... route requests and responses, Command, Query Yes.protocol/api.
export type { LocalApi } from './local-api.js';
export type { AuthFailure, AuthService, ConnContext, DeviceRegistry, DeviceScope, PairingAuth, PairingService, Principal } from './auth.js';
export type { CommandOutcome, DomainRejection, GatewayHost, HostOutcome, UserActor } from './host.js';
