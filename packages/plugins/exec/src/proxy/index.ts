// Filter agent (06 Section 4.3): The only exit from the sandbox that commands to be connected.F3 Wirework.P1-20 This small block (section 13.1 of the division of labour plan).
// For assembly usage: EgressProxy (a) Receive connections, determine, forward; ProxyPortPool Each (in)Agent, root mission) a dedicated port; ProxyRuns Remember the running of each subject at the moment and the respective networked hosts;
// "When did this connection run?" It was injected by assembly.IdentifyConnection), e.g.pool.whoHas (origin.localPort)runs.ownerOf.
export { EgressProxy } from './egress-proxy.js';
export { ProxyPortPool, type AcquireResult, type PortHolder, type PortPoolOptions } from './port-pool.js';
export { ProxyRuns, type RunHandle, type RunStart } from './runs.js';
export type { HeldInfo } from './hold.js';
export type {
  ConnectionOrigin, EgressProxyDeps, HostResolver, IdentifyConnection, ProxyOwner, ProxyPolicy, ProxyRun,
} from './types.js';
