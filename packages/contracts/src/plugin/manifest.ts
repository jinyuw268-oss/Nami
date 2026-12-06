// Plugin list (02 Section 2.2). The third party plugin list is a package directory plugin.json;inline plugins give objects of the same structure in code (2.3 sections).
// Capacity Capability- What?Contribution And it's here.plugin.* In the event data, in protocol (P1-06), here quote.
import type { Capability, Contribution, JsonValue, PluginId, SlotId } from '@product/protocol';

export interface PluginManifest {
  manifestVersion: 1;
  id: PluginId;
  version: string;
  name: string;                         // Display Name
  description: string;
  author?: { name: string; url?: string };  // Author reports. Interface label "author calls himself."
  license?: string;                     // SPDX Identification, self-reported by author
  engines: { host: string; protocol: number[] };  // Host interface version range (e.g. " ^1.0"); supported message protocol version
  entry?: string;                       // Process entrance, relative root.js Or...mjs; third party must fill in, no internal plugin
  requires?: SlotId[];                  // Location to be used on startup, only for checking assembly sequence (7.2)
  contributes: Contribution[];          // What do you offer?
  capabilities: CapabilityRequest[];    // What do you need?
  events?: PluginEventDecl[];           // Your own type of event
  settings?: SettingDecl[];             // Settings you can fill in on the plugin page
  requestsTrust?: { reason: string };   // Desire to be promoted to a trusted third party; only you can decide (4.3)
}

export interface CapabilityRequest { cap: Capability; optional?: boolean; reason: string }  // reason It's the author's note.

export interface PluginEventDecl {
  name: string;                         // Just write "the thing" part; the whole type is ext.<id>.<name>
  v: number;
  schema: JsonSchemaLite;               // Data format, the entire data is not exceeding 16 KB
  description: string;
}

export interface SettingDecl {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'enum' | 'secret';  // secret The person who saved it in the key library.ext.<id> / below, no assembly list
  options?: string[];
  default?: JsonValue;
  required?: boolean;
}

/** Data formats that can be written in the inventory: JSON Schema A collection of kids, the cores turn it into a...protocol Package verification combination function (01 Section 2.5).*/
export type JsonSchemaLite =
  | { type: 'string'; maxLength?: number; enum?: string[] }
  | { type: 'number' | 'integer'; minimum?: number; maximum?: number }
  | { type: 'boolean' }
  | { type: 'array'; items: JsonSchemaLite; maxItems?: number }
  | { type: 'object'; properties: Record<string, JsonSchemaLite>; required?: string[] }  // Unable to allow redundant fields
  | { type: 'model_text' } | { type: 'blob_ref' };          // 01-System ModelText, BlobRef
