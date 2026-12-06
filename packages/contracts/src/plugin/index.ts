// 插件内核的接口（02）：时钟与随机数、清单与能力、位置与扩展点、插件上下文、本人确认与管理操作。
export type { Clock, IdGenerator, Random } from './clock.js';
export type { CapabilityRequest, JsonSchemaLite, PluginEventDecl, PluginManifest, SettingDecl } from './manifest.js';
export type { ChapterNo, HostMethodSpec, PointSpec, RemoteForm, RemoteMethodSpec, ScopeRule, SlotSpec } from './registry.js';
export type { BuiltinPlugin, Contributed, Logger, LogLevel, PluginContext, RemoteProvider } from './context.js';
export type {
  AdminAction, AdminPreview, Assembly, InstalledPlugin, InstalledPluginView, PluginAdmin,
} from './admin.js';
export type { ImplOf, PointImpls, SlotImpls, SlotViews, ViewOf } from './impls.js';
