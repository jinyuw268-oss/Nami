// npm run test:security: Not now a general entrance, only printing the use of the probes (architect 2026-11-12 2030, H Done.
// The reason why we can't sum up: every probe needs something that's running.ST-0.5 The search value file is the first one to be available.ST-1.13 The process number for this machine, ST-0.9 The shell parts need the shell's process number,
// They're accepted entries (in the case of tools/accept/items/(c) or tools/shell-check/The scripts are taken with the things that were detected, and there's no running without parameters.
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
