// PolicyPlatformData（05 第 12.4 节）：与系统有关的判定数据，放在平台清单的 policy 一栏里，判定时就是 PolicyView.platform。
// 五项照 05 第 12.4 节写，没有加字段：判定还要用的敏感读位置、系统保护位置、本产品软件标识走 PolicyView.machine
// （05 第 4.1 节），由本机服务从平台清单的 sandbox、helper 两栏展开后交给判定，不在这里另抄一份。
import { array, integer, named, object, optional, string, type Schema } from '../schema.js';
import { actionCategory, appStrictness, type ActionCategory, type AppStrictness } from '../vocabulary.js';
import { pathTemplate } from './template.js';

export interface PolicyPlatformData {
  /** 命令规则（05 第 3.5 节）。args 从程序名后第一个参数起逐个对位比，只认 * 一种通配；keyArity 是命令键一共几个词，含程序名。 */
  commandRules: { program: string; args?: string[]; category: ActionCategory; keyArity: number; impliesSites?: string[] }[];
  credentialPaths: string[];            // 钥匙串等凭据位置（可用 06b 第 9 节的变量）
  systemConfigPaths: string[];          // 登录项、偏好设置等配置位置
  appCatalog: { appId: string; strictness: AppStrictness; why: string }[];   // 05 第 10.2 节
  safeShortcuts: string[];              // 05 第 10.3 节的安全清单，如 "Primary+C"；Primary 按 desktop.shortcutModifier 展开
}

const nonEmpty = string({ minLength: 1 });

export const policyPlatformData: Schema<PolicyPlatformData> = named('PolicyPlatformData', object({
  commandRules: array(object({
    program: nonEmpty, args: optional(array(string())), category: actionCategory, keyArity: integer({ min: 1 }), impliesSites: optional(array(nonEmpty)),
  })),
  credentialPaths: array(pathTemplate),
  systemConfigPaths: array(pathTemplate),
  appCatalog: array(object({ appId: nonEmpty, strictness: appStrictness, why: nonEmpty })),
  safeShortcuts: array(nonEmpty),
}));
