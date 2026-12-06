// 平台清单 PlatformManifest（06b 第 9 节）：打包配置的一部分（packaging/<系统>/platform.json，打包后在 Contents/Resources/platform.json），
// 集中放所有与系统有关的路径、命令和说明文字，本机服务按它办事，代码里不判断系统。
// 06b：不认识的键、缺必填项，本机服务拒绝启动并说明原因，所以每一层对象都不许多出键。字段与注释照 06b 第 9 节逐项抄。
// 路径类字段里的 ${…} 只能是 template.ts 里的五个（拼错一个字母，敏感位置清单里的那一行就等于没写）。
// ActionCategory、AppStrictness、PermissionKind 三份取值表在 ../vocabulary.ts（05、06b 的类型，事件与接口那一线写的），这里只引。
import { array, boolean, literal, named, object, oneOf, optional, record, refine, string, type Schema } from '../schema.js';
import { permissionKind, type PermissionKind } from '../vocabulary.js';
import { policyPlatformData, type PolicyPlatformData } from './policy-data.js';
import { pathTemplate, startupPathTemplate, templateText } from './template.js';

export interface PlatformManifest {
  manifestVersion: 1;
  os: { family: string; displayName: string };          // 只用于显示和写进提示
  runtime: { node: string; service: string };           // 附带的 Node 与本机服务入口，相对应用根目录；开发清单指向本机装的 Node（11 第 1.1 节）
  helper: {
    executable: string;                                  // 相对应用根目录
    route: 'A' | 'A2' | 'B';                             // 阶段 0 的结论（06b 第 1.3 节）
    standaloneRoute: 'A' | 'B';
    launchCommand?: string[];                            // 路线 B：经系统拉起辅助程序应用的命令
    permissionsHolder: string;                           // 界面上“请给谁授权”
    selfAppIds: string[];                                // 本产品自己的软件标识；握手时连同进程号交给辅助程序（06b 第 3.2 节），也经 PolicyView.machine 交给判定
  };
  shell: {
    program: string; args: string[];                     // 命令 = program + args + [snapshotLoad + 换行 + 命令原文]（06 第 3.4 节）
    envProbeArgs: string[];                              // 启动时用你的登录 shell 取一次环境：输出以 NUL 分隔的“名=值”；空数组表示不取，只用本机服务自己的环境
    snapshotArgs: string[];                              // 启动时拍一次 shell 设置的快照（别名、函数、选项），输出到标准输出
    snapshotLoad: string;                                // 每条命令前先执行的一句：读入快照，快照路径在变量 PRODUCT_SHELL_SNAPSHOT 里；不拍快照的系统写空串，同时 snapshotArgs 为空数组
    // 06b 第 9 节还有第三个取值（Windows 的那个 shell）。写进 packages/ 的源码会被 check:platform 拦（00 第 7.3 节，不设豁免），
    // 先收这两个；怎么写等架构师定（计划“三处暂定”第 1 条）。首版只有 posix（05 第 3.5 节）。
    // TODO(P1-19-1) 做 Windows 版之前补上第三个取值（已登记在 tools/check/open-items.json）
    kind: 'posix' | 'cmd'; displayName: string;
  };
  env: {
    drop: string[];                                      // 整份继承时去掉的变量：只放本产品自己运行要用、不该传给命令的
    set: Record<string, string>;                         // 固定设置的变量（取值里可以用路径变量，可以为空）
    cacheVars: Record<string, string>;                   // 指到草稿区的缓存变量
  };
  policy: PolicyPlatformData;                            // 05 第 12.4 节：命令规则、凭据与系统配置位置、软件目录、安全快捷键
  sandbox: {
    sensitiveReadDeny: string[];                         // 只剩数据目录；你自己加的在设置 exec.denyRead（06 第 4.2 节）。启动时展开，不得用 ${scratch}
    tempWritable: string[];                              // 默认可写的系统临时目录。所有 Agent 共用，不得用 ${scratch}
    runtimeReadRoots: string[];                          // read.mode='only' 时自动补上
    systemWriteProtected: string[];                      // 只给判定层用（05 PolicyView.machine），不再下发到沙箱策略。启动时展开，不得用 ${scratch}
    denialPatterns: string[];                            // 06 第 4.4 节第 3 档；不分大小写地匹配
    detection: ('os_error' | 'os_log' | 'inferred')[];   // 阶段 0 的结论
    loopback: 'proxy_only' | 'deny_product';             // 设置 exec.allowLocalBinding 关着时用的回环策略（06b 第 9 节写 proxy_only）；开着时一律 deny_product：拒绝 05 PolicyView.productEndpoints 里的端口、放行其余回环端口（06 第 4.3 节）
  };
  browser: { channel: 'chrome'; executablePath?: string; installHelpUrl: string; cftAllowed: boolean };
  desktop: {
    available: boolean;
    permissions: PermissionKind[];
    settingsUrls: Partial<Record<PermissionKind, string>>;
    shortcutModifier: 'Meta' | 'Control';
    agentHints: string[];                                // 写进第三层工具说明的系统提示
  };
  lan?: {
    bonjourNameCommand: string[];                        // 读本机 Bonjour 名的命令（程序 + 参数）；标准输出去掉首尾空白后加 ".local"，进局域网 Host 白名单（08 D-16）；不写这一栏的系统没有.local 备选。写了就至少一项、每项不空，路径变量不展开
  };
}

const nonEmpty = string({ minLength: 1 });

// 命令的 shell：快照读入句和拍快照的参数要么都有要么都空（06b 第 9 节“不拍快照的系统写空串，同时 snapshotArgs 为空数组”）；
// 三个参数列表的单项可以是空串（06b 第 9 节“可以为空的只有……”），program、displayName 不行。
const shellSettings = refine(
  object({
    program: nonEmpty, args: array(string()), envProbeArgs: array(string()), snapshotArgs: array(string()), snapshotLoad: string(),
    kind: oneOf(['posix', 'cmd']), displayName: nonEmpty,
  }),
  'snapshotLoad 与 snapshotArgs 要么都写（读入句不空、拍快照的参数不空），要么都空（空串、空数组）（06b 第 9 节）',
  (shell) => (shell.snapshotLoad === '') === (shell.snapshotArgs.length === 0),
);

export const platformManifest: Schema<PlatformManifest> = named('PlatformManifest', object({
  manifestVersion: literal(1),
  os: object({ family: nonEmpty, displayName: nonEmpty }),
  runtime: object({ node: nonEmpty, service: nonEmpty }),
  helper: object({
    executable: nonEmpty, route: oneOf(['A', 'A2', 'B']), standaloneRoute: oneOf(['A', 'B']),
    launchCommand: optional(array(nonEmpty, { minLength: 1 })), permissionsHolder: nonEmpty, selfAppIds: array(nonEmpty),
  }),
  shell: shellSettings,
  env: object({
    drop: array(nonEmpty),
    set: record(templateText, { key: nonEmpty }), cacheVars: record(pathTemplate, { key: nonEmpty }),
  }),
  policy: policyPlatformData,
  sandbox: object({
    sensitiveReadDeny: array(startupPathTemplate), tempWritable: array(startupPathTemplate), runtimeReadRoots: array(pathTemplate),
    systemWriteProtected: array(startupPathTemplate),
    denialPatterns: array(nonEmpty),   // 空的提示文字会匹配所有输出，所以不许为空
    detection: array(oneOf(['os_error', 'os_log', 'inferred'])),   // 06 第 4.4 节的三档来源
    loopback: oneOf(['proxy_only', 'deny_product']),
  }),
  browser: object({ channel: literal('chrome'), executablePath: optional(nonEmpty), installHelpUrl: nonEmpty, cftAllowed: boolean() }),
  desktop: object({
    available: boolean(), permissions: array(permissionKind), settingsUrls: record(nonEmpty, { key: permissionKind }),
    shortcutModifier: oneOf(['Meta', 'Control']), agentHints: array(nonEmpty),
  }),
  lan: optional(object({ bonjourNameCommand: array(nonEmpty, { minLength: 1 }) })),
}));
