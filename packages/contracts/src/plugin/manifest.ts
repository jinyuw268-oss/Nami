// 插件清单（02 第 2.2 节）。第三方插件的清单是包根目录的 plugin.json；内置插件在代码里给出同样结构的对象（2.3 节）。
// 能力 Capability、贡献 Contribution 也出现在 plugin.* 事件的数据里，在 protocol（P1-06），这里引用。
import type { Capability, Contribution, JsonValue, PluginId, SlotId } from '@product/protocol';

export interface PluginManifest {
  manifestVersion: 1;
  id: PluginId;
  version: string;
  name: string;                         // 显示名
  description: string;
  author?: { name: string; url?: string };  // 作者自报，界面标“作者自称”
  license?: string;                     // SPDX 标识，作者自报
  engines: { host: string; protocol: number[] };  // 宿主接口版本范围（如 "^1.0"）；支持的消息协议版本
  entry?: string;                       // 进程入口，相对包根的 .js 或 .mjs；第三方必填，内置插件没有
  requires?: SlotId[];                  // 启动时就要用的位置，只用于检查装配顺序（7.2）
  contributes: Contribution[];          // 提供什么
  capabilities: CapabilityRequest[];    // 要用什么
  events?: PluginEventDecl[];           // 自己的事件类型
  settings?: SettingDecl[];             // 你可以在插件页填写的设置
  requestsTrust?: { reason: string };   // 希望被提升为受信第三方；只有你能决定（4.3）
}

export interface CapabilityRequest { cap: Capability; optional?: boolean; reason: string }  // reason 是作者的说明

export interface PluginEventDecl {
  name: string;                         // 只写“事情”部分；完整类型是 ext.<id>.<name>
  v: number;
  schema: JsonSchemaLite;               // 数据格式，整条数据不超过 16 KB
  description: string;
}

export interface SettingDecl {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'enum' | 'secret';  // secret 存进密钥库的 ext.<id>/ 下，不进装配清单
  options?: string[];
  default?: JsonValue;
  required?: boolean;
}

/** 清单里能写的数据格式：JSON Schema 的一个小子集，内核把它转成 protocol 包的校验组合函数（01 第 2.5 节）。 */
export type JsonSchemaLite =
  | { type: 'string'; maxLength?: number; enum?: string[] }
  | { type: 'number' | 'integer'; minimum?: number; maximum?: number }
  | { type: 'boolean' }
  | { type: 'array'; items: JsonSchemaLite; maxItems?: number }
  | { type: 'object'; properties: Record<string, JsonSchemaLite>; required?: string[] }  // 不允许多余字段
  | { type: 'model_text' } | { type: 'blob_ref' };          // 对应 01 的 ModelText、BlobRef
