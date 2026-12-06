// npm run test:security：现在不是汇总入口，只打印各探针的用法（架构师 2026-11-12 20:30，H 定）。
// 汇总不了的原因：每个探针都要一个运行中的东西——ST-0.5 要先有一份检索值文件，ST-1.13 要本机服务的进程号，ST-0.9 的外壳部分要外壳的进程号，
// 它们由验收条目（tools/accept/items/）或 tools/shell-check/ 的脚本带着被测的东西一起起，不由这里无参数跑。
import { USAGE as ST05 } from './st-0.5/main.js';
import { USAGE as ST09 } from './st-0.9/main.js';
import { APP_USAGE as SANDBOX_APP } from './sandbox/app-hosted.js';
import { USAGE as SANDBOX } from './sandbox/main.js';

export const ST113 = 'node tools/dist/security/st-1.13/main.js --pid <本机服务的进程号> [--json <报告路径>]';

export function usageLines(): string[] {
  return [
    'npm run test:security 只打印各探针的用法，不跑它们（每个探针都要一个运行中的被测对象）。',
    '',
    'ST-0.5（令牌不落盘）：', ...ST05.split('\n').map((line) => `  ${line}`),
    '',
    'ST-0.9（SIGUSR1 不开调试端口）：', `  ${ST09.replace(/^用法：/, '')}`,
    '',
    'ST-1.13（本机服务没有新监听端口）：', `  ${ST113}`,
    '',
    'ST-0.1、ST-0.3、ST-0.4、ST-0.6（产品沙箱；命令行只跑不会引出系统提示的那一类，另一类只由本产品的应用拉起来跑）：', `  ${SANDBOX.replace(/^用法：/, '')}`,
    'ST-0.1 的第二类（只由本产品的测试包拉起来跑，助手的命令行不跑；用法见 docs/04-实施计划/2026-11-12-P1-20-产品沙箱探针.md）：', ...SANDBOX_APP.split('\n').map((line) => `  ${line}`),
    '',
    '外壳上的复测（要开窗口，用户空闲时才跑）见 tools/shell-check/：node tools/dist/shell-check/main.js list',
  ];
}

if (import.meta.main) process.stdout.write(`${usageLines().join('\n')}\n`);
