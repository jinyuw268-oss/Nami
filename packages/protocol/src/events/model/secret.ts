// Key (03 Section 9.3) and desensitized exports (Section 4.4): secret.*, provider.configured (a) To be used; contracts and secrets The plugins are also taken from here. Only by../model.ts Quote and transfer.
import { id, pluginId, type DeviceId, type McpServerId, type PluginId } from '../../ids.js';
import { named, oneOf, refine, string, type Schema } from '../../schema.js';
import { providerId, type ProviderId } from '../shared.js';

/** Key (03 Section 9.3): the service provider's key, MCP Server token, third party plug-in with its own key, mobile device token Hashi.*/
export type SecretSlot =
  | `provider:${ProviderId}`
  | `mcp:${McpServerId}`
  | `ext.${PluginId}/${string}`
  | `gateway.device.${DeviceId}`;

const mcpServerId = id('mcp');
const deviceId = id('dev');

function isSecretSlot(value: string): value is SecretSlot {
  if (value.startsWith('provider:')) return providerId.check(value.slice('provider:'.length)).ok;
  if (value.startsWith('mcp:')) return mcpServerId.check(value.slice('mcp:'.length)).ok;
  if (value.startsWith('gateway.device.')) return deviceId.check(value.slice('gateway.device.'.length)).ok;
  if (!value.startsWith('ext.')) return false;
  const rest = value.slice('ext.'.length);
  const slash = rest.indexOf('/');
  return slash > 0 && slash < rest.length - 1 && pluginId.check(rest.slice(0, slash)).ok;
}

export const secretSlot: Schema<SecretSlot> = named('SecretSlot', refine(
  string(), '密钥位：provider:<服务商>、mcp:<服务器>、ext.<插件>/<名字>、gateway.device.<设备>（03 第 9.3 节）', isSecretSlot,
));

/** It has to pass.SecretRedactor 10 of the 10 exports (10 Section 4.4)*/
export const REDACTION_OUTLETS = [
  'journal', 'blob', 'model_input', 'tool_args', 'child_env', 'log', 'api_error', 'export', 'diagnostic', 'user_text',
] as const;
export type RedactionOutlet = (typeof REDACTION_OUTLETS)[number];
export const redactionOutlet: Schema<RedactionOutlet> = named('RedactionOutlet', oneOf(REDACTION_OUTLETS));
