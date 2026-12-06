// check:commit Section 3.2; Rules CR-14, CR-17, CR-20♪ Don't touch ♪git Path, nature of change, size...
// caliber and calibration of paths and sizes P0-01 Minimum hook (tools/hooks/The old version of the same, the same behavior when changing hooks.
export const LIMITS = { files: 12, lines: 400, packages: 2 } as const;

// Reasons for temporarily saving paths that should not be entered in the warehouse; release back undefined...any level of catalogue, no matter what.
export function pathProblem(file: string): string | undefined {
  const lower = file.normalize('NFC').toLowerCase();
  if (lower.startsWith('agent形象/')) return '原件目录 agent形象/ 不提交，副本在 assets/locked/';
  const segments = lower.split('/');
  const dirs = segments.slice(0, -1);
  if (dirs.includes('node_modules')) return 'node_modules/ 是装出来的依赖';
  if (dirs.includes('out')) return 'out/ 是本地产物';
  if (dirs.includes('.build')) return '.build/ 是 Swift 的构建产物';
  const base = segments.at(-1) ?? '';
  if (base === '.env.example') return undefined;
  if (base === '.env' || base.startsWith('.env.')) return '.env 文件里通常有密钥，只有 .env.example 可以提交';
  if (/\.(?:pem|p12|key)$/.test(base) || base.startsWith('id_rsa') || base.startsWith('id_ed25519')) return '私钥文件';
  if (/\.keychain(?:-db)?$/.test(base)) return '钥匙串导出';
  if (base === '.ds_store') return '.DS_Store 是访达生成的';
  return undefined;
}

const TEST_ARTIFACT: readonly RegExp[] = [
  /(?:^|\/)test\//, /\.test\.[cm]?[jt]sx?$/, /(?:^|\/)fixtures\//, /(?:^|\/)golden\//, /(?:^|\/)scenarios\//, /^tools\/accept\/items\//, /\.cases\.json$/,
];

// Tests, kits, gold files, acceptance entries (in thousands of United States dollars)CR-17: Changed the existing "test changes" in the note.
export function isTestArtifact(file: string): boolean {
  return TEST_ARTIFACT.some((pattern) => pattern.test(file));
}

// The existing scripts, the list of exemptions, should be changed to include "a date agreed by the architect: <date>, >number" or "a date agreed by the user: < date, word" (see para.CR-17 11 Section 2.3, item 10)
// No new tests and sample examples; open-items.json No, no, no.trace-ids.json (a) To add and delete only (section 6.1 of the division of labour plan); allow/Any change you want.
export function needsConsent(change: { path: string; status: string; removed: number }): boolean {
  const { path } = change;
  if (path.startsWith('tools/check/allow/')) return true;
  if (!path.startsWith('tools/check/') || path === 'tools/check/open-items.json' || change.status === 'A') return false;
  return !(path === 'tools/check/trace-ids.json' && change.removed === 0);
}

const NOT_COUNTED = [/(?:^|\/)(?:package-lock\.json|Package\.resolved|Cargo\.lock)$/, /\/(?:fixtures|golden|dist|dist-web)\//];

function packageOf(path: string): string {
  if (path.startsWith('tools/')) return 'tools';
  const parts = path.split('/');
  return parts[1] === 'plugins' ? parts.slice(0, 3).join('/') : parts.slice(0, 2).join('/');
}

// CR-20: Count only packages/and tools/(excluding tools/experiments/Lock the file, the clamp, the gold file, the product doesn't count.
export function measure(changes: readonly { path: string; added: number; removed: number }[]): { files: number; lines: number; packages: string[] } {
  const counted = changes.filter(({ path }) => (path.startsWith('packages/') || path.startsWith('tools/')) && !path.startsWith('tools/experiments/') && !NOT_COUNTED.some((pattern) => pattern.test(path)));
  return {
    files: counted.length,
    lines: counted.reduce((sum, change) => sum + change.added + change.removed, 0),
    packages: [...new Set(counted.map(({ path }) => packageOf(path)))].sort(),
  };
}
