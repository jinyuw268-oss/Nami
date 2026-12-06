// 位置与扩展点的登记表格式（02 第 5.1、5.2、3.6 节）。位置标识 SlotId、扩展点标识 PointId、能力标识 CapabilityId 在 protocol
// （组件报告与 plugin.* 事件要用）。每个位置和扩展点的 methods、hostApi、metaSchema 填什么，归接口所属的那一章。
import type { CapabilityId, PluginId, PointId, Schema, SlotId } from '@product/protocol';

/** 接口的归属章（02 第 5.1 节表里括号中的章号）。02 没给写法，暂定。 */
export type ChapterNo = '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10';

export interface SlotSpec {
  id: SlotId;
  title: string;                        // 界面上的名字，例如“执行记录”
  iface: string;
  owner: ChapterNo;
  protected: boolean;
  defaultProvider: PluginId;
  consequence?: string;                 // 受保护位置被换后要说的后果（9.2）
  remote: RemoteForm | null;            // null：只能由进程内插件担任
}

export interface PointSpec { id: PointId; title: string; iface: string; owner: ChapterNo; metaSchema?: Schema<unknown>; remote: RemoteForm | null }

export interface RemoteForm {
  version: number;                      // 可远程接口的版本（10.8）
  methods: RemoteMethodSpec[];          // 宿主调插件的方法，线上名为 call.<位置或扩展点>.<方法>
  hostApi?: HostMethodSpec[];           // 担任这个位置时额外能调的宿主方法
  adapter: 'generic' | PluginId;        // 通用代理，或归属章写的内置适配层
}

export interface RemoteMethodSpec {
  name: string;
  params: Schema<unknown>;
  result: Schema<unknown>;
  stream: 'none' | 'result' | 'both';   // result：返回前可分多段；both：双向，例如转接标准输入输出
  timeoutMs: number;
  idleTimeoutMs?: number;               // 流式时两段之间的最长间隔
  cancellable: boolean;
}

/** 范围核对规则的名字；规则写在内核里（02 第 3.6 节的表）。02 没给名字的写法，暂定为字符串。 */
export type ScopeRule = string;

/** 宿主方法逐次检查的说明（02 第 3.6 节）。 */
export interface HostMethodSpec<P = unknown, R = unknown> {
  method: string;                       // 例如 'host.events.append'
  needs: CapabilityId | null;           // null：所有第三方插件都能调
  scope?: ScopeRule;
  params: Schema<P>;
  result: Schema<R>;
  stream: 'none' | 'result';            // result：最终返回之前可以分多段送回
  timeoutMs: number;
  rate?: { perSecond: number; burst: number };
}
