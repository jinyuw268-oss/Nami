// 归类的中间结果：ClassifiedAction 加上判定还要的几样事实（上限按层、软件、外部工具服务器比，网站按渠道和解析地址判）。
// 写进 policy.decided 的只有 action。
import type { ActionCategory, AppIdentity, ClassifiedAction, GrantScope, Layer, McpServerId } from '@product/protocol';

export interface Found {
  readonly action: ClassifiedAction;
  /** 动作所在的层；协作工具一类没有层，不按层比上限（4.2 第 2 步第 2 小步）。 */
  readonly layer?: Layer;
  readonly app?: AppIdentity;
  readonly mcpServer?: McpServerId;
  readonly configHash?: string;
  readonly plugin?: { readonly providerId: string; readonly tool: string };
  /** 网站动作：哪个渠道（浏览器、过滤代理）；代理解析到的地址（5.2）。 */
  readonly site?: { readonly channel: 'browser' | 'proxy'; readonly resolved?: string };
  /** 定死的规则：never_app、scheme 是底线拒绝；outward_app 是第三层按软件严格程度先问（10.3）。 */
  readonly rule?: 'never_app' | 'scheme' | 'outward_app';
  /** 按“默认档先问、只看不动拒绝、完全放开放行”判，不查档位表（10.3 的软件严格程度）。 */
  readonly guarded?: true;
  /** 不进审批、直接拒绝（9.1 里辅助程序没发出的几种：遮挡、前台不符、提权的目标）。 */
  readonly deny?: true;
  /** 权限申请批准后建的命令授权用哪个类别（7.3）：申请的命令按 3.5 归出的类别。 */
  readonly grantAs?: ActionCategory;
  /** 可选范围再收窄（every_action 的软件只给“只这一次”，10.2）。 */
  readonly scopes?: readonly GrantScope[];
}
