// 确定性自测的子进程入口：跑一个场景，把最后一条的 hash、规范化序列、verify 结论写成 JSON。每次运行一个新进程（11 第 5.6 节）。
// 用法：node tools/dist/scenarios/run-one.js <场景名> <运行位置> <输出文件>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Scenario } from './harness.js';
import { SCENARIOS } from './index.js';

export interface RunOutput { scenario: string; lastHash: string; normalized: string[]; verify: string; violations: string[] }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

async function main(argv: readonly string[]): Promise<number> {
  const [name, base, out] = argv;
  const def = SCENARIOS.find((d) => d.name === name);
  if (def === undefined || base === undefined || out === undefined) {
    process.stderr.write(`用法：run-one <场景名> <运行位置> <输出文件>；场景有 ${SCENARIOS.map((d) => d.name).join('、')}\n`);
    return 2;
  }
  fs.rmSync(base, { recursive: true, force: true });
  const mounted = def.mount?.();
  const s = await Scenario.open({
    root: ROOT, script: def.script, base,
    ...(mounted?.providers === undefined ? {} : { providers: mounted.providers }),
  });
  try {
    await def.run(s);
    const events = await s.events();
    const normalized = await s.normalized();
    await s.stop();
    const report = await s.verify();
    const result: RunOutput = {
      scenario: def.name, lastHash: events.at(-1)?.hash ?? '', normalized, verify: report.result,
      violations: [...s.scriptedViolations(), ...report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked').map((i) => `${i.id} ${i.status}`)],
    };
    fs.writeFileSync(out, `${JSON.stringify(result)}\n`);
    return 0;
  } finally {
    await s.close();
  }
}

process.exitCode = await main(process.argv.slice(2));
