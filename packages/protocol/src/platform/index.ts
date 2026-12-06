// 平台清单的类型与校验：PlatformManifest、PolicyPlatformData（06b 第 9 节、05 第 12.4 节）。
// 取值表（ActionCategory、AppStrictness、PermissionKind）在 ../vocabulary.ts，从 protocol 的根转出，这里不再有自己的一份。
export { platformManifest, type PlatformManifest } from './manifest.js';
export { policyPlatformData, type PolicyPlatformData } from './policy-data.js';
export { PATH_VARIABLES, type PathVariable } from './template.js';
