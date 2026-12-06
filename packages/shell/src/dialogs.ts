// 外壳弹的两种系统对话框的接口。真实现（Electron 的 dialog）在组装处；自动测试一律用假的，不弹真对话框。
// 对话框挂在主窗口上、阻塞该窗口（模态）；signal 一触发（到期、本机服务没了）就要把对话框关掉并返回。

export interface ConfirmSpec {
  title: string;
  /** 内核生成的段落，原样显示，外壳不加不减。 */
  paragraphs: readonly string[];
  confirmLabel: string;
  cancelLabel: string;
  /** 回车默认按哪个；highest 级默认“取消”（02 第 8.2 节）。 */
  defaultButton: 'confirm' | 'cancel';
  /** 有值就带一个复选框，没勾选就按拒绝（high 起，02 第 8.2 节）。 */
  acknowledgeLabel?: string;
}

export interface ConfirmAnswer {
  button: 'confirm' | 'cancel';
  acknowledged: boolean;
}

export interface PickFolderSpec {
  title: string;
  multiple: boolean;
}

export interface AlertSpec {
  title: string;
  message: string;
  buttons: readonly string[];
  /** buttons 里默认按钮的序号。 */
  defaultIndex: number;
}

export interface Dialogs {
  /** 没有主窗口可挂时也要能弹（本机服务停了，窗口可能都在）。返回按下的按钮在 buttons 里的序号。 */
  alert(spec: AlertSpec): Promise<number>;
  /** 被 signal 关掉时返回 undefined。 */
  confirm(spec: ConfirmSpec, signal: AbortSignal): Promise<ConfirmAnswer | undefined>;
  /** null：你取消了（或被 signal 关掉）。 */
  pickFolder(spec: PickFolderSpec, signal: AbortSignal): Promise<readonly string[] | null>;
}
