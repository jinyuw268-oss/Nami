// V-00-2 Writing performance measurements (01 Section 6.5 7 moves; see: True SQLite Store + Write to the suitable layer, write 10 seconds at the rhythm of 500 bars per second
// Every submission (in %2)JournalStore.appendSealed) time-consuming and append end-to-end time; double-drive 20,000 simultaneous caps. Not entered verify.
//
// Runs (in the warehouse root directory, with the tool chain)Node, when the machine is silent: 1 minute load below core:
//   export PATH="${HOME}/.local/share/team-agent/toolchain/node-v26.13.0-darwin-arm64/bin:${PATH}"
//   npm run bench -w @product/journal# First tsc -b Build (Script Read)dist/Run another script
// Equivalent to: npx tsc -b packages/plugins/journal && node packages/plugins/journal/bench/v002.mjs
// Set Data Directory As out/tmp/v002/Down, and then you'll be out.
//
// Output: First row Node Version, CPU, core and initial load; one line per rhythm (bar, real rate, time-consuming submission)p50/p95/p99/max, the number of articles per group,
// append End to End p50/p95/p99/max); upper limit line; end load; last line "decided": not less than 500 per second, submitted p99 The goal is to reach the target in 20 milliseconds.
// Maximum value exceeds 250 ms mark "just to find out why" and loads are not less than the nuclei mark at or at the end of the load.
// Node The version is not.node-version The one that was written was tumbled out (exit number 2): The number of other versions does not count.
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

/** Every tick Hand it over.perTick- The bar, the rhythm, the rhythm.rate × seconds Article. 12*/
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
