// check:commit 的纯规则（11 第 3.2 节；规则 CR-14、CR-17、CR-20），不碰 git：路径、改动的性质、大小。
// 路径与大小的口径和 P0-01 的最小钩子（tools/hooks/ 里的旧版）一致，换钩子时行为不变。
export const LIMITS = { files: 12, lines: 400, packages: 2 } as const;

// 暂存了不该进仓库的路径时给出原因；放行返回 undefined。任一层目录、不分大小写。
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

// 测试、夹具、黄金文件、验收条目（CR-17）：改了既有的，说明里的“测试改动”不能写“无”。
export function isTestArtifact(file: string): boolean {
  return TEST_ARTIFACT.some((pattern) => pattern.test(file));
}

// 改既有的检查脚本、豁免清单，说明里要有“已获架构师同意：<日期>，<编号>”或“已获用户同意：<日期、一句话>”（CR-17，11 第 2.3 节第 10 项）。
// 新增的检查与样例不要；open-items.json 不要；trace-ids.json 只增不删的不要（分工计划第 6.1 节）；allow/ 下任何改动都要。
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

// CR-20 的数法：只算 packages/ 与 tools/（不含 tools/experiments/），锁文件、夹具、黄金文件、生成物不算。
export function measure(changes: readonly { path: string; added: number; removed: number }[]): { files: number; lines: number; packages: string[] } {
  const counted = changes.filter(({ path }) => (path.startsWith('packages/') || path.startsWith('tools/')) && !path.startsWith('tools/experiments/') && !NOT_COUNTED.some((pattern) => pattern.test(path)));
  return {
    files: counted.length,
    lines: counted.reduce((sum, change) => sum + change.added + change.removed, 0),
    packages: [...new Set(counted.map(({ path }) => packageOf(path)))].sort(),
  };
}
