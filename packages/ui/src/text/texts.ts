// (b) Fixed writing (07 Section 4,8.5, 12.1). All the fixed writings are concentrated here, and the exchange of letters is only this place;
// The name of the product is provisional (name not yet finalized, but not yet available).P1-25 Section 2 of the plan)PRODUCT_NAME One place.
import type { SlotId } from '@product/protocol';
import type { ConnectionState } from '@product/client';

export const PRODUCT_NAME = '本产品';

export const SLOT_NAMES: Readonly<Record<SlotId, string>> = Object.freeze({
  journal: '执行记录', secrets: '密钥库', policy: '审批与权限', sandbox: '沙箱',
  gateway: '本机接口', models: '模型接入', runtime: 'Agent 运行时', orchestrator: '协作编排',
});

/** Section 9.2: Protected location is not the consequence of the product being carried by a banner (art.SlotSpec.consequence...only five protected places.*/
export const SLOT_CONSEQUENCES: Readonly<Partial<Record<SlotId, string>>> = Object.freeze({
  journal: '画面是否对应真实执行，不再由本产品保证',
  policy: '哪些操作先问你、能不能拦下，不再由本产品保证',
  sandbox: '越界能否被系统拦下，不再由本产品保证',
  gateway: '谁能看、谁能下命令，不再由本产品保证，手机上的标识由这个部件转达',
  secrets: '你的模型密钥由这个插件保管',
});

export const TEXTS = Object.freeze({
  connecting: '正在连接本机服务',
  detailEmpty: '选中一个 Agent 或任务看详情',
  componentsUnknown: '组件情况未知：无法确认执行记录、审批、沙箱是否为产品自带',
  untrustedNetwork: '仅在可信网络使用',
  dataDirPermissions: '数据目录别的用户也能读写，请按说明修正',
  resyncing: '正在重新同步',
  rejected: (message: string): string => `本机服务拒绝了这个连接：${message}`,
  reconnect: '重新连接',
  disconnectedNever: '与本机服务断开 · 还没有收到过数据',
  disconnectedAt: (time: string): string => `与本机服务断开 · 最后更新于 ${time}`,
  untrustedComponent: (slotName: string, plugin: string, version: string, consequence: string | undefined): string =>
    `当前的${slotName}不是产品自带的（${plugin} ${version}）${consequence === undefined ? '' : `：${consequence}`}`,
  moreBanners: (n: number): string => `还有 ${n} 条`,
  faultVersionMismatch: '界面版本与本机服务不一致，请重新加载',
  faultBadSnapshot: '收到的状态格式不对，界面不敢显示它；请重新加载',
  faultProjectionError: '推算状态时出了错，界面已停止更新；请重新加载',
  reload: '重新加载',
  cancel: '取消',
  fullAccessTitle: '开启完全放开？',
  fullAccessWhat: '开启后，Agent 写文件、联网、对外发送都不再先问你；它们的命令不在沙箱里运行，能读写你这个系统账户能读写的所有地方，联网不经过滤。',
  fullAccessStill: '仍然有效：付款交给你本人完成；抹盘、删系统目录直接拒绝；操作没授权的桌面软件仍先问你。',
  fullAccessQueued: (n: number): string => `有 ${n} 条请求在排队，开启后仍要你逐条处理。`,
  fullAccessSchedules: (k: number): string => `有 ${k} 个定时任务开着，开启期间它们也按完全放开运行。`,
  fullAccessConfirm: '开启完全放开',
  fullAccessBanner: '完全放开中：Agent 的操作不再先问你，命令不在沙箱里运行',
  modeReadOnly: '只看不动',
  modeWorkspace: '工作范围内自动',
  modeFull: '完全放开',
  safetyTitle: '安全说明',
  safetyIntroLead: '下面这些事，本产品防不住，或者只能缩小。请看完再决定怎么用。这一页以后在“设置”里的“安全说明”随时能看到。',
  safetyMeans: '意味着什么',
  safetyMitigation: '本产品做了什么来缩小',
  safetyShown: '界面怎么告诉你',
  safetyAdvice: '你可以选的加固',
  safetyDismiss: '知道了',
  modelWrote: '模型写的，未核实',
  modelWroteLabel: '模型写的 · 未核实',
  modelExpand: '展开',
  modelCollapse: '收起',
  modelTruncatedHint: '内容很长，已截断',
  modelFetchingFull: '正在取全文…',
  /** View name; Stage 1 only dialogue, scenes, tasks with phase 2, 3.*/
  viewChat: '对话',
  viewTasks: '任务',
  settings: '设置',
  viewSettings: '设置',
  loginTitle: '需要登录',
  loginDesktop: '桌面应用：请从应用里重新打开窗口。',
  loginStandalone: '单独运行：到运行本机服务的终端输入 login，取一个新的登录地址，在浏览器里打开它。',
  loginInProgress: '正在登录…',
  loginFailed: '登录没有成功',
  unauthorizedDesktop: '登录已失效，请从应用里重新打开窗口',
  unauthorizedStandalone: '到终端输入 login 取新的登录地址',
}) satisfies Record<string, string | ((...args: never[]) => string)>;

const CONNECTION_LABELS: Readonly<Record<ConnectionState['kind'], string>> = Object.freeze({
  connecting: '正在连接', catching_up: '正在补齐', live: '已连接', disconnected: '已断开', unauthorized: '登录已失效', rejected: '连接被拒绝', resyncing: '正在重新同步',
});

export function connectionLabelText(kind: ConnectionState['kind']): string {
  return CONNECTION_LABELS[kind];
}
