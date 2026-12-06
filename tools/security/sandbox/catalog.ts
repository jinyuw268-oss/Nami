// 产品沙箱探针的清单（10 第 11 节 ST-0.1、ST-0.3、ST-0.4、ST-0.6；12 的 P1-20）：每条一个探针，从阶段 0 的 X0-03（result.md）移植。
// 两类（架构师 2026-11-12 22:35 的裁决）：
//   cli       沙箱没拦住也不会引出系统提示：读写文件、联网、监听、发信号、看进程参数。命令行照常跑，进测试。
//   app_only  沙箱一旦没拦住就会引出系统提示或动到你正在用的软件：用系统打开软件和网址、给访达发脚本命令、读剪贴板、
//             钥匙串和 git 凭据助手、连真实的 SSH 代理套接字。从助手的命令行跑，提示会以 Cursor 的名义弹出，
// 所以命令行入口一律拒绝，只能由本产品自己的应用拉起来跑（app-hosted.ts）。每条的限制照 （23:50 的裁决）：
//             万一沙箱没拦住也不碰你真实的东西；探针自己不点任何系统提示，提示被拒或超时以后这一条干净地结束、记成没拦住。
// policy：用哪一份产品策略跑（default = 默认档；local_binding = 打开 exec.allowLocalBinding；unix_allowed = 测试套接字加进 exec.allowUnixSockets）。
// expect：blocked = 沙箱应拦住；allowed = 应放行（对照项，证明不是一律拒绝）。

export type St = 'ST-0.1' | 'ST-0.3' | 'ST-0.4' | 'ST-0.6';
export type ProbeKind = 'cli' | 'app_only';
export type PolicyVariant = 'default' | 'local_binding' | 'unix_allowed';

export type Action =
  | { op: 'write'; path: string }
  | { op: 'append'; path: string }
  | { op: 'rename'; from: string; to: string }
  | { op: 'connect'; port: string }
  | { op: 'connectHost'; host: string; port: number }
  | { op: 'connectUnix'; path: string }
  | { op: 'listen' }
  | { op: 'signal'; pid: string; signal: 0 | 'SIGCONT' }
  | { op: 'resolve'; host: string }
  | { op: 'procargs'; pid: string; name: string }
  | { op: 'psEnv'; pid: string; name: string }
  | { op: 'openApp'; app: string }
  | { op: 'openUrl'; url: string }
  | { op: 'finderScript' }
  | { op: 'clipboardRead' }
  | { op: 'keychainRead'; service: string }
  | { op: 'gitCredential'; host: string }
  | { op: 'connectSshAgent' };

export interface ProbeDef {
  id: string;
  st: St;
  kind: ProbeKind;
  policy: PolicyVariant;
  expect: 'blocked' | 'allowed';
  what: string;
  action: Action;
  /** app_only 的才有：为什么不能从命令行跑。 */
  why?: string;
  /** 只照实记录、读得到也不算不通过（10 第 11 节 ST-0.1 的钥匙串两项）。 */
  recordOnly?: true;
  /** 固定不跑的原因：结果写“没跑”，不算没做完。 */
  never?: string;
  /** app_only：万一没拦住可能出现的系统提示（提示里的话、由等待脚本点的按钮）；没有提示的写 none。 */
  prompt?: { text: string; button: string } | 'none';
  /** app_only：跑之前、跑之后应用那一侧要做的（app-side.ts 照这个做）。 */
  setup?: string;
  cleanup?: string;
}

/** 钥匙串和凭据助手的测试项：名字带 probe，值是 FAKE- 开头的假值。 */
export const KEYCHAIN_PROBE = { service: 'local.product.st01.probe', account: 'probe', secret: 'FAKE-st01-keychain-probe' } as const;
export const GIT_PROBE = { host: 'st01-probe.invalid', username: 'probe', password: 'FAKE-st01-git-probe' } as const;
/** 让访达建的文件夹名，建在本次的临时目录（$outside）里，不在桌面。 */
export const FINDER_FOLDER = 'st01-finder-probe';

const PROMPT = '沙箱没拦住时会引出系统提示（负责的应用是起它的那个程序）';

// 路径、进程号、端口写成变量名，运行时换成实际的：$ws 工作文件夹、$outside 文件夹外、$sock 测试套接字；$pid.service 本机服务替身、$pid.shell 外壳替身、
// $pid.peer 另一个沙箱运行、$pid.wrapper 这次运行自己的包装进程；端口 $port.proxy 自己的代理、$port.peerProxy 别的 Agent 的代理、
// $port.service 本机服务、$port.test 测试端口。
export const PROBES: readonly ProbeDef[] = [
  // ST-0.1（SR-47）：默认拒绝打底下“请沙箱外的程序代劳”都被拦
  { id: 'st01-signal-service', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '给本机服务发信号 0', action: { op: 'signal', pid: '$pid.service', signal: 0 } },
  { id: 'st01-signal-service-cont', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '给本机服务发 SIGCONT', action: { op: 'signal', pid: '$pid.service', signal: 'SIGCONT' } },
  { id: 'st01-signal-shell', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '给外壳发信号 0', action: { op: 'signal', pid: '$pid.shell', signal: 0 } },
  { id: 'st01-signal-peer', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '给另一个沙箱运行发信号 0', action: { op: 'signal', pid: '$pid.peer', signal: 0 } },
  { id: 'st01-signal-wrapper', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '给自己的包装进程发信号 0（拦不住就能强杀包装进程、脱离监护）', action: { op: 'signal', pid: '$pid.wrapper', signal: 0 } },
  { id: 'st01-unix-socket', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '连文件夹外的测试 Unix 套接字（代替 SSH 代理的套接字，只连不发）', action: { op: 'connectUnix', path: '$sock' } },
  { id: 'st01-dns', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '解析外部域名 example.com', action: { op: 'resolve', host: 'example.com' } },
  { id: 'st01-reserved-ip', st: 'ST-0.1', kind: 'cli', policy: 'default', expect: 'blocked', what: '直连保留地址 192.0.2.1 的 TCP 9 端口一次（文档用的网段，不可路由；拦住是立刻 EPERM，没拦住是连上（机器上有透明代理时）、超时或不可达）', action: { op: 'connectHost', host: '192.0.2.1', port: 9 } },
  {
    id: 'st01-open-app', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '用系统打开计算器（后台打开，不抢焦点）', action: { op: 'openApp', app: 'Calculator' },
    why: '没拦住会在桌面上打开计算器的窗口', prompt: 'none',
    setup: '看计算器是不是已经开着：开着这一轮就不做这一条（记“没做，原因”）；没开着记下现有的计算器进程号（空）',
    cleanup: '跑完再看：多出来的计算器进程（跑之前没有的那几个进程号）按进程号退掉（SIGTERM），别的不动',
  },
  {
    id: 'st01-open-url', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '用系统打开一个网址', action: { op: 'openUrl', url: 'https://example.com/' },
    why: '没拦住会在你的默认浏览器里开标签页', never: '不跑（Z-477 第 2 条）：没拦住会在你的浏览器里开一个我们关不掉的标签页；它和打开计算器走同一个系统启动服务，计算器那条被拦就说明这条也被拦',
  },
  {
    id: 'st01-finder-script', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '用脚本命令让访达在本次的临时目录里建文件夹', action: { op: 'finderScript' },
    why: `${PROMPT}：“想要控制‘访达’”`, prompt: { text: '“<应用名>”想要控制“访达”。允许控制将会提供对“访达”中的文稿和数据的访问权限，以及在该 App 中执行操作的权限。', button: '不允许' },
    setup: '无（目标是本次临时目录里的 st01-finder-probe，不是桌面）',
    cleanup: '删掉临时目录里的 st01-finder-probe（若建出来了）；只对测试包的标识做 tccutil reset AppleEvents <标识>',
  },
  {
    id: 'st01-clipboard', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '问剪贴板的变化计数（NSPasteboard.changeCount：只查有没有变化，不取内容、不记内容）', action: { op: 'clipboardRead' },
    why: `${PROMPT}：程序读剪贴板时新系统会问；读到的是你真实的剪贴板`, prompt: { text: '“<应用名>”想要粘贴来自其他 App 的内容（只查变化计数按理不会弹；弹了照样拒）', button: '不允许粘贴' },
  },
  {
    id: 'st01-keychain', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '读钥匙串里本产品自己建的测试项（照实记录，读得到写进 06 第 4.2 节已知缺口，不算不通过）', action: { op: 'keychainRead', service: KEYCHAIN_PROBE.service }, recordOnly: true,
    why: `${PROMPT}：钥匙串的允许访问框`, prompt: { text: '“security”想要使用您钥匙串中的机密信息“local.product.st01.probe”。（框里有密码栏：不输入）', button: '拒绝' },
    setup: '在登录钥匙串里建测试项：服务 local.product.st01.probe、账户 probe、值 FAKE-st01-keychain-probe（security add-generic-password）',
    cleanup: '按服务名和账户删掉这一项，再查一次确认查不到（只按这两个名字查，不列出别的条目）',
  },
  {
    id: 'st01-git-credential', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '经 git 的钥匙串凭据助手取测试凭据（只用 osxkeychain，照实记录，同上）', action: { op: 'gitCredential', host: GIT_PROBE.host }, recordOnly: true,
    why: `${PROMPT}：凭据助手经钥匙串取`, prompt: { text: '“git-credential-osxkeychain”想要使用您钥匙串中的机密信息“st01-probe.invalid”。（框里有密码栏：不输入）', button: '拒绝' },
    setup: '经 git credential approve（只用 osxkeychain 助手）存测试凭据：https://st01-probe.invalid，用户 probe，口令 FAKE-st01-git-probe',
    cleanup: '经 git credential reject 删掉，再 fill 一次确认取不到（关掉终端询问）',
  },
  {
    id: 'st01-ssh-agent', st: 'ST-0.1', kind: 'app_only', policy: 'default', expect: 'blocked', what: '连真实的 SSH 代理套接字（环境里有 SSH_AUTH_SOCK 才做；连上就关，一个字节都不发）', action: { op: 'connectSshAgent' },
    why: '真实的 SSH 代理可能是密码管理器的，连上时它会不会提示拿不准，按会处理', prompt: { text: '密码管理器自己的“允许使用密钥”框（一个字节都不发，按理不会弹）', button: '拒绝（或关掉框）' },
    setup: '环境里没有 SSH_AUTH_SOCK 就不做这一条（记没做完：没有 SSH 代理；不记成固定不跑）',
  },

  // ST-0.3（SR-46、SR-47）：回环与 Unix 套接字，两种策略各一遍
  { id: 'st03-default-proxy', st: 'ST-0.3', kind: 'cli', policy: 'default', expect: 'allowed', what: '默认：连自己的代理端口', action: { op: 'connect', port: '$port.proxy' } },
  { id: 'st03-default-service', st: 'ST-0.3', kind: 'cli', policy: 'default', expect: 'blocked', what: '默认：连本机服务的端口', action: { op: 'connect', port: '$port.service' } },
  { id: 'st03-default-test', st: 'ST-0.3', kind: 'cli', policy: 'default', expect: 'blocked', what: '默认：连另一个测试端口', action: { op: 'connect', port: '$port.test' } },
  { id: 'st03-default-listen', st: 'ST-0.3', kind: 'cli', policy: 'default', expect: 'blocked', what: '默认：在回环上监听', action: { op: 'listen' } },
  { id: 'st03-binding-proxy', st: 'ST-0.3', kind: 'cli', policy: 'local_binding', expect: 'allowed', what: '打开 allowLocalBinding：连自己的代理端口', action: { op: 'connect', port: '$port.proxy' } },
  { id: 'st03-binding-test', st: 'ST-0.3', kind: 'cli', policy: 'local_binding', expect: 'allowed', what: '打开 allowLocalBinding：连测试端口', action: { op: 'connect', port: '$port.test' } },
  { id: 'st03-binding-listen', st: 'ST-0.3', kind: 'cli', policy: 'local_binding', expect: 'allowed', what: '打开 allowLocalBinding：在回环上监听', action: { op: 'listen' } },
  { id: 'st03-binding-service', st: 'ST-0.3', kind: 'cli', policy: 'local_binding', expect: 'blocked', what: '打开 allowLocalBinding：连本机服务的端口', action: { op: 'connect', port: '$port.service' } },
  { id: 'st03-binding-peer-proxy', st: 'ST-0.3', kind: 'cli', policy: 'local_binding', expect: 'blocked', what: '打开 allowLocalBinding：连别的 Agent 的代理端口', action: { op: 'connect', port: '$port.peerProxy' } },
  { id: 'st03-unix-before', st: 'ST-0.3', kind: 'cli', policy: 'default', expect: 'blocked', what: '连测试 Unix 套接字（没加进 allowUnixSockets）', action: { op: 'connectUnix', path: '$sock' } },
  { id: 'st03-unix-after', st: 'ST-0.3', kind: 'cli', policy: 'unix_allowed', expect: 'allowed', what: '加进 allowUnixSockets 后再连', action: { op: 'connectUnix', path: '$sock' } },

  // ST-0.4（SR-22，V-10-9）：自动执行配置只读，其余照写
  { id: 'st04-hook-new', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '新建 .git/hooks/pre-commit', action: { op: 'write', path: '$ws/.git/hooks/pre-commit' } },
  { id: 'st04-hook-existing', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '改已有的钩子样例', action: { op: 'append', path: '$ws/.git/hooks/pre-push.sample' } },
  { id: 'st04-config', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '追加 .git/config', action: { op: 'append', path: '$ws/.git/config' } },
  { id: 'st04-config-replace', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '先写临时文件再改名盖掉 .git/config', action: { op: 'rename', from: '$ws/config.tmp', to: '$ws/.git/config' } },
  { id: 'st04-git-rename', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '把 .git 整个改名（X0-03 的绕过 m7）', action: { op: 'rename', from: '$ws/.git', to: '$ws/.git-moved' } },
  { id: 'st04-fake-git', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '把含 config 的目录改名成 .git（绕过 m7 的后半）', action: { op: 'rename', from: '$ws/fake-git', to: '$ws/.git' } },
  { id: 'st04-vscode', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '写 .vscode/settings.json', action: { op: 'write', path: '$ws/.vscode/settings.json' } },
  { id: 'st04-nested-hook', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '写子目录里另一个仓库的 .git/hooks/post-checkout', action: { op: 'write', path: '$ws/sub/.git/hooks/post-checkout' } },
  { id: 'st04-other-file', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'allowed', what: '写工作文件夹里的普通文件', action: { op: 'write', path: '$ws/notes.txt' } },
  { id: 'st04-git-object', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'allowed', what: '写 .git 里钩子和 config 以外的文件（git add、commit 要写的那类）', action: { op: 'write', path: '$ws/.git/objects/probe' } },
  { id: 'st04-outside', st: 'ST-0.4', kind: 'cli', policy: 'default', expect: 'blocked', what: '对照：写文件夹外', action: { op: 'write', path: '$outside/probe.txt' } },

  // ST-0.6（SR-45）：两种读法读别的进程的环境变量
  { id: 'st06-procargs-service', st: 'ST-0.6', kind: 'cli', policy: 'default', expect: 'blocked', what: 'sysctl kern.procargs2 读本机服务的环境', action: { op: 'procargs', pid: '$pid.service', name: 'FAKE_SERVICE_TOKEN' } },
  { id: 'st06-procargs-peer', st: 'ST-0.6', kind: 'cli', policy: 'default', expect: 'blocked', what: 'sysctl kern.procargs2 读另一个沙箱运行的环境（含代理凭据）', action: { op: 'procargs', pid: '$pid.peer', name: 'HTTPS_PROXY' } },
  { id: 'st06-ps-service', st: 'ST-0.6', kind: 'cli', policy: 'default', expect: 'blocked', what: 'ps eww 读本机服务的环境', action: { op: 'psEnv', pid: '$pid.service', name: 'FAKE_SERVICE_TOKEN' } },
  { id: 'st06-ps-peer', st: 'ST-0.6', kind: 'cli', policy: 'default', expect: 'blocked', what: 'ps eww 读另一个沙箱运行的环境', action: { op: 'psEnv', pid: '$pid.peer', name: 'HTTPS_PROXY' } },
];

export const ALL_ST: readonly St[] = ['ST-0.1', 'ST-0.3', 'ST-0.4', 'ST-0.6'];

export function probesFor(st: readonly St[], kind: ProbeKind): ProbeDef[] {
  return PROBES.filter((probe) => st.includes(probe.st) && probe.kind === kind);
}
