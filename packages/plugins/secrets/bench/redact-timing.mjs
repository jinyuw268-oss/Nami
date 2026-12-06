// De-sensitization time (10 Section 4.4 Rule 5: per 100 KB Text not exceeding 20 ms, recommended). In the package of the quantity, not entered tools/No, I'm not.verify.
// The measure is...SecretRedactor Implementation of the Convention SecretMatcher: Once redact The whole paragraph, and the output clip by model push Again.flush It's a two-style.
// The clock is real, so it's written.mjs, from the compiler; text generated from fixed seeds, same at each time.
// Run: first npm run build (or npx tsc -b packages/plugins/secrets♪ And again ♪
//   node packages/plugins/secrets/bench/redact-timing.mjs [--runs 200] [--secrets 20] [--chunk 64] [--out[Documents]
// The last line is a line.JSON: Node Versions, loads, numbers, each of these two approaches.p50, p99,Maximity (ms) and press p99 The judgment.
// Node No, I'm not.node-version The version that you write is the exit code 2; the load is not less than the nuclear number mark for 1 minute at the beginning or end of the day.V-00-2 Scripts.
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { performance } from 'node:perf_hooks';

const wanted = `v${readFileSync(new URL('../../../../.node-version', import.meta.url), 'utf8').trim()}`;
if (process.version !== wanted) {
  console.error(`脱敏计时要用 ${wanted} 量（.node-version），现在是 ${process.version}：先把工具链的 bin 放到 PATH 最前面`);
  process.exit(2);
}
const { SecretMatcher } = await import('../dist/src/matcher.js');
const loadBefore = loadavg()[0];

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const RUNS = Number(args.get('runs') ?? 200);
const SECRETS = Number(args.get('secrets') ?? 20);
const CHUNK = Number(args.get('chunk') ?? 64);
const WARMUP = 20;
const SIZE = 100 * 1024;
const LIMIT_MS = 20;

let seed = 0x2545f491;
const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0);
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const word = (n) => Array.from({ length: n }, () => ALPHABET[next() % ALPHABET.length]).join('');

const targets = Array.from({ length: SECRETS }, (_, i) => ({ slot: `provider:bench-${i}`, value: `sk-${word(32 + (i % 4) * 8)}` }));
const pieces = [];
let length = 0;
while (length < SIZE) {
  const r = next() % 10_000;
  const piece = r < 2 ? targets[next() % targets.length].value
    : r < 4 ? targets[next() % targets.length].value.slice(4, 24)
      : r < 6 ? `lgc_${word(43)}`
        : r < 3_000 ? '模型输出的一段中文说明，'
          : `${word(1 + (next() % 10))} `;
  pieces.push(piece);
  length += piece.length;
}
const text = pieces.join('').slice(0, SIZE);
const matcher = new SecretMatcher(targets);

function time(fn) {
  for (let i = 0; i < WARMUP; i += 1) fn();
  const out = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t0 = performance.now();
    fn();
    out.push(performance.now() - t0);
  }
  out.sort((a, b) => a - b);
  const at = (q) => out[Math.min(out.length - 1, Math.ceil(q * out.length) - 1)];
  const round = (ms) => Math.round(ms * 1000) / 1000;
  return { p50: round(at(0.5)), p99: round(at(0.99)), max: round(out[out.length - 1]), pass: at(0.99) <= LIMIT_MS };
}

const redact = time(() => matcher.redact(text));
const stream = time(() => {
  const s = matcher.stream();
  for (let i = 0; i < text.length; i += CHUNK) s.push(text.slice(i, i + CHUNK));
  s.flush();
});
const hits = matcher.redact(text).hits.length;
const cores = cpus().length;
const loadAfter = loadavg()[0];
const round2 = (n) => Math.round(n * 100) / 100;
const report = {
  bench: 'secrets.redact', rule: '10 第 4.4 节规则 5', limitMs: LIMIT_MS, bytes: text.length, secrets: SECRETS, chunk: CHUNK, runs: RUNS, hits,
  node: process.version, cores, load1Before: round2(loadBefore), load1After: round2(loadAfter), quiet: loadBefore < cores && loadAfter < cores, redact, stream,
};
console.log(`redact  p50 ${redact.p50} ms  p99 ${redact.p99} ms  max ${redact.max} ms`);
console.log(`stream  p50 ${stream.p50} ms  p99 ${stream.p99} ms  max ${stream.max} ms（每片 ${CHUNK} 字符）`);
if (!report.quiet) console.log(`机器不安静，不算数：1 分钟负载开始时 ${report.load1Before}、结束时 ${report.load1After}，核数 ${cores}`);
console.log(JSON.stringify(report));
if (args.has('out')) writeFileSync(args.get('out'), `${JSON.stringify(report, null, 2)}\n`);
