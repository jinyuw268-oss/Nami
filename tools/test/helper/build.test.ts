// Build and place support programs (in the case of tools/helper/build.ts: Retain the position in the package bundle.json It's...layout.helper; the temporary signature for the development, fixed marking, and then the signature can run.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { repoRoot } from '../../check/lib/files.js';
import { runProbe } from '../../conformance/helper.js';
import { buildHelper, installDevHelper, installHelper } from '../../helper/build.js';
import { loadBundleConfig } from '../../package/config.js';
import { makeTempDir } from '../support.js';

const config = loadBundleConfig(repoRoot);
if (!config.ok) throw new Error(config.problems.join('\n'));
const { layout, tools } = config.config;

test('installHelper 拷到包里的 layout.helper，可执行，内容不变', async () => {
  const binary = await buildHelper(repoRoot);
  const app = path.join(makeTempDir('helper-install'), 'Product.app');
  const target = installHelper(binary, app, layout.helper);
  assert.equal(target, path.join(app, 'Contents', 'Helpers', 'product-helper'));
  assert.equal(fs.statSync(target).mode & 0o777, 0o755);
  assert.ok(fs.readFileSync(target).equals(fs.readFileSync(binary)));
  assert.deepEqual(fs.readdirSync(path.dirname(target)), ['product-helper']);
});

test('installDevHelper：临时签名、Hardened Runtime、标识 <bundle id>.dev.product-helper，签完 sandbox-probe 照样能跑', async () => {
  const target = path.join(makeTempDir('helper-dev'), 'out', 'dev', 'product-helper');
  const dev = await installDevHelper(repoRoot, target);
  assert.ok(dev.ok, dev.ok ? '' : dev.reason);
  assert.equal(dev.path, target);
  assert.equal(dev.identifier, `${config.config.app.bundleId}.dev.product-helper`);
  const { stderr } = await promisify(execFile)(tools.codesign, ['--display', '--verbose=2', target]);
  assert.match(stderr, new RegExp(`^Identifier=${dev.identifier.replaceAll('.', '\\.')}$`, 'm'));
  assert.match(stderr, /^Signature=adhoc$/m);
  assert.match(stderr, /flags=0x[0-9a-f]+\(.*\badhoc\b.*\bruntime\b.*\)/);
  const probe = await runProbe(target);
  assert.equal(probe.code, 0);
});
