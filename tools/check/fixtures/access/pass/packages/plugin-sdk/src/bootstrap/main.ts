// 插件进程一侧的引导代码可以读写标准输入输出（02 第 8.2 节）。
const { stdin, stdout } = process;
stdin.pipe(stdout);
