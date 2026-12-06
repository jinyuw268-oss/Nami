import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeCheck, splitArtifactArgs } from '../../check/secrets.js';
import { runCheck } from '../../check/lib/run.js';
import type { CheckReport } from '../../check/lib/report.js';
import { makeTempDir, writeFiles } from '../support.js';

// A string like a key is all spelled out while running, and there is no complete source code (CR-14).
const body43 = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zAb7cDe0fGh3';
const LOGIN_CODE = ['lgc', body43].join('_');
const PEM = ['-----BEGIN', 'RSA PRIVATE', 'KEY-----'].join(' ');
const FAKE = ['FAKE', 'secret', 'q7Lm2Np9Rt4Vw8Xz'].join('-');
const LONG_VALUE = 'k9Qw3Er7Ty1Ui5Op2As6Df0Gh4Jk8Lz';

async function scan(files: Record<string, string>, artifacts: readonly string[] = []): Promise<{ report: CheckReport; root: string }> {
  const root = makeTempDir('secrets');
  writeFiles(root, files);
  const report = await runCheck(makeCheck(artifacts.map((dir) => path.join(root, dir))), root, { kind: 'all' });
  return { report, root };
}

const where = (report: CheckReport): string[] => report.findings.map((f) => `${f.rule} ${f.file}:${f.line}:${f.col}`);

test('[CR-14] 仓库文本里的已知格式（secret-patterns.json）、关键字后的长串赋值都报，只报位置和类别、不复述内容', async () => {
  const { report } = await scan({
    'src/a.ts': `const ok = 1;\nconst code = '${LOGIN_CODE}';\n`,
    'docs/b.md': `第一行\n${PEM}\n`,
    'config/c.json': `{ "api_key": "${LONG_VALUE}" }\n`,
  });
  assert.deepEqual(where(report), ['CR-14 config/c.json:1:4', 'CR-14 docs/b.md:2:1', 'CR-14 src/a.ts:2:15']);
  for (const finding of report.findings) {
    assert.ok(!finding.message.includes(body43) && !finding.message.includes(LONG_VALUE));
  }
});

test('[CR-14] 不报：fakeSecret() 的假密钥、关键字后的短值或纯字母、FAKE- 开头的值、排除目录里的文件', async () => {
  const { report } = await scan({
    'test/a.test.ts': `const key = '${FAKE}';\nconst token = 'abc123';\nconst password = 'abcdefghijklmnopqrstuvwxyzabcdef';\nconst secret = '${FAKE}${LONG_VALUE}';\n`,
    'tools/experiments/x0-01/notes.md': `${LOGIN_CODE}\n`,
    'tools/check/fixtures/demo/fail/a.ts': `${PEM}\n`,
  });
  assert.deepEqual(where(report), []);
});

test('[CR-14] .env 与 .env.* 进了仓库就报（.env.example 不报），私钥文件、钥匙串导出也报', async () => {
  const { report } = await scan({ '.env': 'A=1\n', 'app/.env.local': 'B=2\n', '.env.example': 'A=\n', 'keys/id_rsa': 'x\n' });
  assert.deepEqual(where(report), ['CR-14 .env:1:1', 'CR-14 app/.env.local:1:1', 'CR-14 keys/id_rsa:1:1']);
});

test('[CR-13] 构建产物：要进安装包的包的 dist/（不含测试）里，假密钥也算；testkit、tools 的 dist 与 dist/test 不查', async () => {
  const { report } = await scan({
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*", "tools"] }\n',
    'packages/app/package.json': '{ "name": "@product/app", "version": "0.0.0" }\n',
    'packages/app/dist/src/index.js': `export const x = 1;\nexport const y = '${FAKE}';\n`,
    'packages/app/dist/test/a.test.js': `const t = '${FAKE}';\n`,
    'packages/app/dist/src/b.test.js': `const t = '${FAKE}';\n`,
    'packages/testkit/package.json': '{ "name": "@product/testkit", "version": "0.0.0" }\n',
    'packages/testkit/dist/src/core.js': `const t = '${FAKE}';\n`,
    'tools/package.json': '{ "name": "@product/tools", "version": "0.0.0" }\n',
    'tools/dist/x.js': `const t = '${FAKE}';\n`,
  });
  assert.deepEqual(where(report), ['CR-13 packages/app/dist/src/index.js:2:19']);
});

test('[CR-13] --artifacts 指定的目录全部查，假密钥也算；不给就不读 out/', async () => {
  const files = { 'out/run-1/logs/service.log': `line\nrequest body ${FAKE}\n`, 'out/run-1/events.jsonl': '{"ok":true}\n' };
  const without = await scan(files);
  assert.deepEqual(where(without.report), []);
  const withDir = await scan(files, ['out/run-1']);
  assert.deepEqual(where(withDir.report), ['CR-13 out/run-1/logs/service.log:2:14']);
});

test('--artifacts 可以给多个，从参数里拿掉后其余照常交给通用的参数解析；后面没跟目录是错误', () => {
  assert.deepEqual(splitArtifactArgs(['--artifacts', 'a', '--json', 'r.json', '--artifacts', 'b']), { artifacts: ['a', 'b'], rest: ['--json', 'r.json'] });
  assert.throws(() => splitArtifactArgs(['--artifacts']), /--artifacts/);
});
