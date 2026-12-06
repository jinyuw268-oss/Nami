// Format of the registration form for the location and extension points (02 Section 5.1, 5.2, 3.6).SlotId, Extension Point Mark PointId Capability markers CapabilityId Yes.protocol
// (Participation reporting and plugin.* Event to use. Each location and extension point methods, hostApi, metaSchema Fill in what, the chapter on the interface.
import type { CapabilityId, PluginId, PointId, Schema, SlotId } from '@product/protocol';

/** The interface's attribution chapter (02 Chapter in brackets in Table 5.1).02 is not written, provisional.*/
export type ChapterNo = '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10';

export interface SlotSpec {
  id: SlotId;
  title: string;                        // The names on the interface, like "execution record."
  iface: string;
  owner: ChapterNo;
  protected: boolean;
  defaultProvider: PluginId;
  consequence?: string;                 // Consequences of changing protected position (9.2)
  remote: RemoteForm | null;            // null: Only process plugins
}

export interface PointSpec { id: PointId; title: string; iface: string; owner: ChapterNo; metaSchema?: Schema<unknown>; remote: RemoteForm | null }

export interface RemoteForm {
  version: number;                      // Remotely interfaced version (10.8)
  methods: RemoteMethodSpec[];          // The method for the host plugin, the online name call.< Location or extension point>. > Method
  hostApi?: HostMethodSpec[];           // The extra host method for this position.
  adapter: 'generic' | PluginId;        // General agents, or internal fittings written in the belongings
}

export interface RemoteMethodSpec {
  name: string;
  params: Schema<unknown>;
  result: Schema<unknown>;
  stream: 'none' | 'result' | 'both';   // result_: multiple sections before return; both: Two-way, e.g., transfer to standard input output
  timeoutMs: number;
  idleTimeoutMs?: number;               // Maximum interval between two segments during flow
  cancellable: boolean;
}

/** Name of the scope check rule; rule in the internal check (02 Table for Section 3.6).02 No name given, tentatively string.*/
export type ScopeRule = string;

/** Note on the host method of the examination on a step-by-step basis (Section 3.6 of 02).*/
export interface HostMethodSpec<P = unknown, R = unknown> {
  method: string;                       // For example, 'host.events.append'
  needs: CapabilityId | null;           // null: All third-party plugins can be adjusted
  scope?: ScopeRule;
  params: Schema<P>;
  result: Schema<R>;
  stream: 'none' | 'result';            // result: May be returned in multiple parts before eventual return
  timeoutMs: number;
  rate?: { perSecond: number; burst: number };
}
