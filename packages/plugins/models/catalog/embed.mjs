// - Put it on.catalog/providers.json Enter code, generate src/catalog-data.ts: builtin.models Not since the file was filed.catalog/Contents
// The directory data is going with the code.providers.json It's still the only source; it's only run once: npm run catalog:embed -w @product/models
// (or a package directory)node catalog/embed.mjs).test/catalog.test.ts Check the sides and forget the run-in.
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
