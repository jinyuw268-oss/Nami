// Interfacing of the inner core (02): Clock and random numbers, lists and capabilities, location and extension points, context of the plugin, personal confirmation and management operations.
export type { Clock, IdGenerator, Random } from './clock.js';
export type { CapabilityRequest, JsonSchemaLite, PluginEventDecl, PluginManifest, SettingDecl } from './manifest.js';
export type { ChapterNo, HostMethodSpec, PointSpec, RemoteForm, RemoteMethodSpec, ScopeRule, SlotSpec } from './registry.js';
export type { BuiltinPlugin, Contributed, Logger, LogLevel, PluginContext, RemoteProvider } from './context.js';
export type {
  AdminAction, AdminPreview, Assembly, InstalledPlugin, InstalledPluginView, PluginAdmin,
} from './admin.js';
export type { ImplOf, PointImpls, SlotImpls, SlotViews, ViewOf } from './impls.js';
