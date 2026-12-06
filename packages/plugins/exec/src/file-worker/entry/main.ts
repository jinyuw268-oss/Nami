// 文件工作进程的入口脚本（06 第 3.2 节；：入口单独放 entry/，access.json 的 stdio 只放行这个目录）。
// 随应用发布，由沙箱启动器用附带的 Node 起：node --disable-sigusr1 <本脚本> <备份暂存目录>。环境里没有 NODE_OPTIONS（06 第 3.4 节）。
// 打包把它单独打成一个文件（packaging/macos/bundle.json 的 bundles 里一项，输出 service/file-worker.mjs）。
// 输入输出就是标准输入输出；备份暂存目录由本机服务指定（在这个 Agent 的草稿区 tmp/ 下，沙箱里写得进，服务端读得到）。
import { runFileWorker } from '../worker.js';

const backupDir = process.argv[2];
if (backupDir === undefined || backupDir === '') {
  process.stderr.write('用法：file-worker <备份暂存目录>\n');
  process.exitCode = 2;
} else {
  await runFileWorker({ input: process.stdin, output: process.stdout, backupDir });
}
