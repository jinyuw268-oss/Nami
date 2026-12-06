// 所有 Node 进程（本机服务、第三方插件进程、文件工作进程）的启动参数都带这些（11 第 9.1 节；10 SR-44）：
// --disable-sigusr1 禁止用 SIGUSR1 信号开启调试会话。外壳、开发入口、沙箱启动器都从这里取，不各写一份。
// 同时不带任何 --inspect 类参数、环境里不带 NODE_OPTIONS（10 SR-44）；能否挡住同一用户的其他进程由 V-10-1 实测。
export const NODE_REQUIRED_ARGS: readonly string[] = Object.freeze(['--disable-sigusr1']);
