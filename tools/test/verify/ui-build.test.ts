import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildUi } from '../../build-ui.js';
import { UI_BUILD_STAMP, uiBuildState, writeUiBuildStamp } from '../../verify/ui-build.js';
import { makeTempDir, writeFiles } from '../support.js';

// verify, accept Before you build the interface, you'll be able to recreate it by a summary of content.
function built(): string {
  const root = makeTempDir('ui-build');
  writeFiles(root, {
    'src/entry.ts': 'export const a = 1;\n',
    'src/styles.css': 'body { color: red; }\n',
    'tools/build-ui.ts': '// 构建脚本\n',
    'package-lock.json': '{}\n',
    'dist-web/index.html': '<!doctype html>\n',
    'dist-web/assets/app-AAAAAAAA.js': 'export{};\n',
    'dist-web/assets/styles-BBBBBBBB.css': 'body{color:red}\n',
  });
  writeUiBuildStamp(root, { outDir: 'dist-web', js: 'app-AAAAAAAA.js', css: 'styles-BBBBBBBB.css', inputs: ['src/entry.ts', 'src/styles.css', '<define:X>'] });
  return root;
}

test('界面构建刚打完：记下的产物都在、源文件内容没变，算新的，不重建（Z-468）', () => {
  const root = built();
  assert.deepEqual(uiBuildState(root), { fresh: true });
  const stamp = fs.readFileSync(path.join(root, UI_BUILD_STAMP), 'utf8');
  assert.match(stamp, /"src\/entry\.ts"/);
  assert.match(stamp, /"tools\/build-ui\.ts"/);
  assert.doesNotMatch(stamp, /<define:X>/);
});

test('界面源文件、构建脚本、锁文件的内容变了就要重建，说明写出是哪个文件；改回原样又算新的', () => {
  const root = built();
  for (const rel of ['src/entry.ts', 'tools/build-ui.ts', 'package-lock.json']) {
    const file = path.join(root, rel);
    const before = fs.readFileSync(file);
    fs.writeFileSync(file, `${before.toString('utf8')}// 改了\n`);
    const state = uiBuildState(root);
    assert.equal(state.fresh, false, rel);
    assert.match(state.fresh ? '' : state.reason, new RegExp(`${rel.replace(/[./]/g, '\\$&')} 变了`), rel);
    fs.writeFileSync(file, before);
    assert.deepEqual(uiBuildState(root), { fresh: true }, rel);
  }
});

test('按内容比、不按时间：只改了修改时间不重建', () => {
  const root = built();
  const later = new Date(Date.UTC(2030, 0, 1));
  fs.utimesSync(path.join(root, 'src', 'entry.ts'), later, later);
  assert.deepEqual(uiBuildState(root), { fresh: true });
});

test('没有构建记录、产物缺了、记下的源文件删了，都要重建', () => {
  const missingStamp = built();
  fs.rmSync(path.join(missingStamp, UI_BUILD_STAMP));
  assert.deepEqual(uiBuildState(missingStamp), { fresh: false, reason: `没有构建记录 ${UI_BUILD_STAMP}` });
  const missingOutput = built();
  fs.rmSync(path.join(missingOutput, 'dist-web', 'assets', 'app-AAAAAAAA.js'));
  assert.deepEqual(uiBuildState(missingOutput), { fresh: false, reason: '产物 dist-web/assets/app-AAAAAAAA.js 不在了' });
  const missingInput = built();
  fs.rmSync(path.join(missingInput, 'src', 'styles.css'));
  assert.deepEqual(uiBuildState(missingInput), { fresh: false, reason: 'src/styles.css 不在了' });
  const broken = built();
  fs.writeFileSync(path.join(broken, UI_BUILD_STAMP), '{"outDir": 3}\n');
  assert.deepEqual(uiBuildState(broken), { fresh: false, reason: '构建记录的格式不对' });
});

test('build:ui 报出这次打进包里的源文件（相对仓库根，排好序），构建记录就记这些', async () => {
  const root = makeTempDir('ui-build-inputs');
  writeFiles(root, {
    'src/entry.ts': "import { greeting } from './greeting.js';\nexport const message: string = greeting('界面');\n",
    'src/greeting.ts': 'export const greeting = (name: string): string => `你好，${name}`;\n',
    'src/unused.ts': 'export const unused = 1;\n',
    'src/styles.css': 'body { color: red; }\n',
  });
  const result = await buildUi({ root, entry: 'src/entry.ts', styles: 'src/styles.css', outDir: 'dist-web', title: '本产品', alias: {} });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.inputs, ['src/entry.ts', 'src/greeting.ts', 'src/styles.css']);
});
