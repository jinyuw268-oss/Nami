// V-00-2 写入性能实测（01 第 6.5 节第 7 步；判法见）：真 SQLite 存储 + 写入适配层，按每秒 500 条的节奏写 10 秒
// 记每次提交（JournalStore.appendSealed）的耗时和 append 的端到端耗时；再量一次 2 万条同时提交的上限。不进 verify。
//
// 跑法（在仓库根目录，用工具链的 Node，机器安静时：1 分钟负载低于核数）：
//   export PATH="${HOME}/.local/share/team-agent/toolchain/node-v26.13.0-darwin-arm64/bin:${PATH}"
//   npm run bench -w @product/journal       # 先 tsc -b 构建（脚本读 dist/），再跑本脚本
// 等价于：npx tsc -b packages/plugins/journal && node packages/plugins/journal/bench/v002.mjs
// 数据目录建在 out/tmp/v002/ 下，跑完删掉。
//
// 输出：第一行 Node 版本、CPU、核数和开始时的负载；每个节奏一行（条数、实际速率、提交耗时 p50/p95/p99/max、每组条数、
// append 端到端 p50/p95/p99/max）；上限一行；结束时的负载；最后一行“判定”：速率不低于每秒 500 条、提交 p99 不超过 20 毫秒算达标，
// 最大值超过 250 毫秒标“要查原因”，开始或结束时负载不低于核数标“机器不安静，不算数”。
// Node 版本不是.node-version 写的那个就报错退出（退出码 2）：别的版本量的数不算数。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

const root = path.resolve(import.meta.dirname, '../../../..');
const wanted = `v${fs.readFileSync(path.join(root, '.node-version'), 'utf8').trim()}`;
if (process.version !== wanted) {
  console.error(`V-00-2 要用 ${wanted} 量（.node-version），现在是 ${process.version}：先把工具链的 bin 放到 PATH 最前面`);
  process.exit(2);
}
const dist = path.join(root, 'packages/plugins/journal/dist/src/index.js');
if (!fs.existsSync(dist)) {
  console.error('没有 packages/plugins/journal/dist：先运行 npx tsc -b packages/plugins/journal');
  process.exit(2);
}
const { SqliteJournalStore, JournalWriter } = await import(dist);
const { coreEventCatalog } = await import(path.join(root, 'packages/protocol/dist/src/index.js'));
const { SeededIds } = await import(path.join(root, 'packages/testkit/dist/src/index.js'));

const RATE = 500;
const P99_MS = 20;
const MAX_MS = 250;
const cores = os.cpus().length;
const load = () => os.loadavg()[0];
const clock = { now: () => Date.now(), sleep: (ms) => sleep(ms) };
const pct = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const fmt = (xs) => `p50=${pct(xs, 0.5).toFixed(2)} p95=${pct(xs, 0.95).toFixed(2)} p99=${pct(xs, 0.99).toFixed(2)} max=${Math.max(...xs).toFixed(2)} ms`;
const draft = (i) => ({
  type: 'journal.retention_changed', v: 1, provenance: 'observed', actor: { kind: 'system', module: 'journal' }, scope: {},
  data: { policy: { keyframes: { days: 7, maxBytes: 1000 + i }, otherBlobs: { days: 30, maxBytes: 2000 + i } } },
});
const source = { plugin: 'builtin.journal', version: '0.1.0' };
const dataRoot = path.join(root, 'out/tmp/v002');

async function withStore(seed, fn) {
  fs.mkdirSync(dataRoot, { recursive: true });
  const dir = fs.mkdtempSync(path.join(dataRoot, 'data-'));
  const store = SqliteJournalStore.open(dir);
  try {
    const commits = [];
    const sizes = [];
    const real = store.appendSealed.bind(store);
    store.appendSealed = async (events) => {
      const t = performance.now();
      try {
        return await real(events);
      } finally {
        commits.push(performance.now() - t);
        sizes.push(events.length);
      }
    };
    const writer = await JournalWriter.open({ store, clock, ids: new SeededIds({ seed, clock }), catalog: coreEventCatalog });
    return await fn(writer, commits, sizes);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** 每 tick 交 perTick 条、按时刻表补齐节奏，共 rate × seconds 条。 */
function paced(label, perTick, seconds = 10) {
  return withStore(perTick, async (writer, commits, sizes) => {
    const total = RATE * seconds;
    const tickMs = (1000 * perTick) / RATE;
    const e2e = [];
    const pending = [];
    const start = performance.now();
    for (let i = 0; i < total; i += perTick) {
      const wait = start + (i / perTick) * tickMs - performance.now();
      if (wait > 0) await sleep(wait);
      for (let k = 0; k < perTick && i + k < total; k += 1) {
        const t = performance.now();
        pending.push(writer.appendAs(source, [draft(i + k)]).then(() => e2e.push(performance.now() - t)));
      }
    }
    await Promise.all(pending);
    const rate = total / ((performance.now() - start) / 1000);
    console.log(`${label}：${total} 条，${rate.toFixed(0)} 条/s；提交 n=${commits.length} ${fmt(commits)}；每组条数 p50=${pct(sizes, 0.5)} max=${Math.max(...sizes)}；append 端到端 ${fmt(e2e)}`);
    return { label, rate, p99: pct(commits, 0.99), max: Math.max(...commits) };
  });
}

function burst(n) {
  return withStore(99, async (writer) => {
    const t = performance.now();
    await Promise.all(Array.from({ length: n }, (_, i) => writer.appendAs(source, [draft(i)])));
    console.log(`上限（${n} 条同时提交，每组不超过 200 条）：${(n / ((performance.now() - t) / 1000)).toFixed(0)} 条/s`);
  });
}

const before = load();
console.log(`node ${process.version}；${os.cpus()[0]?.model ?? '?'}，${cores} 核；开始时 1 分钟负载 ${before.toFixed(2)}`);
const results = [await paced('每秒 500 条，每 2 ms 一条', 1), await paced('每秒 500 条，每 20 ms 十条', 10)];
await burst(20_000);
const after = load();
console.log(`结束时 1 分钟负载 ${after.toFixed(2)}`);
const verdicts = results.map((r) => {
  const ok = r.rate >= RATE * 0.99 && r.p99 <= P99_MS;
  return `${r.label} ${ok ? '达标' : '不达标'}${r.max > MAX_MS ? `（最大 ${r.max.toFixed(0)} ms 超过 ${MAX_MS} ms，要查原因）` : ''}`;
});
const quiet = before < cores && after < cores;
console.log(`判定：${verdicts.join('；')}${quiet ? '' : `；机器不安静（负载不低于 ${cores} 核），不算数`}`);
