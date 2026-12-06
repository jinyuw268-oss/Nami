// 控件探测（05 第 10.4 节）：判定需要的控件事实，由辅助程序在发出点击、按键前读出（06b 的 ui.element_at、ui.focused）。
import type { AppIdentity } from '@product/protocol';

export interface ElementProbe {
  /** 软件有没有给出控件信息。 */
  readable: boolean;
  /** 辅助功能接口的角色，如按钮、文本框。 */
  role?: string; subrole?: string;
  /** 名字、标题、说明里第一个非空的，最多 200 字。 */
  label?: string;
  enabled?: boolean;
  /** 安全输入框；不读它的值。 */
  secure?: boolean;
  windowTitle: string;
  app: AppIdentity;
  /** 角色 + 文字 + 所在窗口的摘要；发出时核对用。 */
  digest: string;
}
