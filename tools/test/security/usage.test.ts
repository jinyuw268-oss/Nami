import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, parseJsonObject } from '../../check/lib/json.js';
import { usageLines } from '../../security/usage.js';

test('[11-4.2] test:security 只打印各探针的用法：ST-0.5、ST-0.9、ST-1.13 都在，不跑探针', () => {
  const text = usageLines().join('\n');
  for (const probe of ['ST-0.5', 'ST-0.9', 'ST-1.13']) assert.ok(text.includes(probe), probe);
  assert.match(text, /st-0\.5\/main\.js/);
  assert.match(text, /st-0\.9\/main\.js/);
  assert.match(text, /st-1\.13\/main\.js/);
});

test('[11-4.2] package.json 的 test:security 指向打印用法的入口，而且这个入口的源文件在', () => {
  const parsed = parseJsonObject('package.json', fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  assert.ok(parsed.ok);
  const scripts = parsed.doc.value['scripts'];
  assert.ok(isRecord(scripts));
  assert.match(String(scripts['test:security']), /tools\/dist\/security\/usage\.js/);
  assert.ok(fs.existsSync(path.join(repoRoot, 'tools', 'security', 'usage.ts')));
});
