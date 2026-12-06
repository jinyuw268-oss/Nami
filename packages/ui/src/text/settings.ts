// Sets the fixed text of the page (07 Section 11.1 "Dark of command"): notes to 06 Sections 4.1 to 4.3 are all system words. [tentative] users can re-adjust after they have read the wording.
import type { SettingKey } from '@product/protocol';

export type SandboxKey = Extract<SettingKey, 'exec.denyRead' | 'exec.allowUnixSockets' | 'exec.allowLocalBinding' | 'exec.netAllowAll'>;

export interface SandboxItemText {
  readonly key: SandboxKey;
  readonly kind: 'paths' | 'switch';
  readonly title: string;
  /** One article; the recitation wrapped in the same width.*/
  readonly lines: readonly string[];
}

export const SETTINGS_TEXTS = Object.freeze({
  title: '设置',
  sandboxTitle: '命令的沙箱',
  sandboxNote: '下面四项都只对以后启动的命令生效，已经在跑的不变。每项下面写着现在生效的值。',
  pathsHint: '一行写一个路径',
  save: '保存',
  saving: '正在保存…',
  saved: '已保存，对以后启动的命令生效',
  on: '打开',
  current: '现在生效：',
  currentEmpty: '空',
  currentOn: '打开',
  currentOff: '关着',
});

export const SANDBOX_ITEMS: readonly SandboxItemText[] = Object.freeze([
  {
    key: 'exec.denyRead', kind: 'paths', title: '沙箱里不能读的位置',
    lines: [
      '沙箱里的命令和文件工具读不到这些位置。',
      'Agent 需要读时会先问你，你批准后那一次在沙箱外运行，或者你给一个以后都可读的授权。',
      '完全放开下不起作用。',
      '默认是空的：SSH 密钥、云服务凭据、`~/.npmrc` 里的令牌、浏览器资料都读得到，要挡就加在这里。本产品的数据目录由沙箱另外挡，不用加。',
    ],
  },
  {
    key: 'exec.allowUnixSockets', kind: 'paths', title: '允许命令连接的本机套接字',
    lines: ['套接字文件的路径，默认空。例如 `SSH_AUTH_SOCK` 指的那一个、Docker 的。'],
  },
  {
    key: 'exec.allowLocalBinding', kind: 'switch', title: '允许命令监听和连接本机端口',
    lines: ['默认关。打开后开发服务器、本机数据库可以用了；本产品自己的端口和别的 Agent 的代理端口仍然连不上。'],
  },
  {
    key: 'exec.netAllowAll', kind: 'switch', title: '命令访问公网网站不再逐个问',
    lines: ['默认关。打开后命令仍在沙箱里、仍经过滤代理，公网网站不再逐个问，你拒绝过的仍拒；本机和内网地址的规矩不变；不认代理设置、自己直接联网的程序照样连不上，要申请在沙箱外运行一次。'],
  },
]);
