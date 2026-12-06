// 把 catalog/providers.json 编进代码，生成 src/catalog-data.ts：builtin.models 打成单文件后没有 catalog/ 目录
// 目录数据要跟着代码走。providers.json 仍是唯一的出处；改了它就跑一次：npm run catalog:embed -w @product/models
// （或在包目录 node catalog/embed.mjs）。test/catalog.test.ts 核对两边一致，忘了跑会红。
import { readFileSync, writeFileSync } from 'node:fs';

const source = new URL('./providers.json', import.meta.url);
const target = new URL('../src/catalog-data.ts', import.meta.url);
const data = JSON.parse(readFileSync(source, 'utf8'));
const body = JSON.stringify(data, null, 2);
writeFileSync(target, [
  '// 由 catalog/embed.mjs 从 catalog/providers.json 生成，不要手改；改目录改 providers.json 再重新生成（Z-411）。',
  'import type { JsonValue } from \'@product/protocol\';',
  '',
  `export const BUNDLED_CATALOG: JsonValue = ${body};`,
  '',
].join('\n'));
