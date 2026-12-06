// Spelling of the current location (06 Section 3.1, 4.2): Check the work folders when you are on a mission MachineLocations Here.K)
// And the intercept records.exec.denyRead The catalogue is all here.out/tmp/Down, home directory is fake (CR-15).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkWorkspacePath, denyReadEntries, denyReadEntryFor, expandHome, machineLocations } from '../src/index.js';
import { demoManifest, tempDir } from './support/fixtures.js';

// The main directory in the setup is out/tmp The fake directory, the word count is registered in tools/check/allow/tests.json.
const TILDE = '~';

const scratch = tempDir('locations');
after(() => { scratch.cleanup(); });
const make = (...parts: string[]): string => {
  const dir = path.join(scratch.dir, ...parts);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const home = make('home');
const dataDir = make('data');
const appRoot = make('app');
const tempRoot = make('tmp');

test('[06-3.1][Z-486][Z-505] machineLocations：sensitive 是平台清单的敏感读位置加设置 exec.denyRead（展开 ~）；凭据位置不算', () => {
  const manifest = { ...demoManifest, policy: { ...demoManifest.policy, credentialPaths: ['${home}/creds/vault', '${scratch}/keys'] } };
  const machine = machineLocations({ manifest, home, dataDir, appRoot, tempRoot, denyRead: [`${TILDE}/.ssh`, '/elsewhere/secrets', 'relative/x'] });
  assert.deepEqual([machine.home, machine.dataDir, machine.appRoot], [home, dataDir, appRoot]);
  assert.deepEqual(machine.sensitive, [dataDir, path.join(home, '.ssh'), '/elsewhere/secrets']);
});

test('[ST-1.6][Z-486] 拼出的位置交给 checkWorkspacePath：在 exec.denyRead 的位置里面、或把它包在里面，都不能当工作文件夹；不相干的照常可以', () => {
  const inside = make('home', '.ssh', 'work');
  const projects = make('home', 'projects');
  make('home', 'projects', 'keys');
  const other = make('home', 'other');
  const machine = machineLocations({ manifest: demoManifest, home, dataDir, appRoot, tempRoot, denyRead: [`${TILDE}/.ssh`, `${TILDE}/projects/keys`] });
  assert.deepEqual(checkWorkspacePath(inside, machine), { ok: false, reason: 'sensitive_location' });
  assert.deepEqual(checkWorkspacePath(projects, machine), { ok: false, reason: 'contains_protected' });
  assert.deepEqual(checkWorkspacePath(make('data', 'inner'), machine), { ok: false, reason: 'data_directory' });
  assert.deepEqual(checkWorkspacePath(other, machine), { ok: true, real: other });
});

test('[Z-487] expandHome：只认 ~ 和 ~/…，按给的主目录展开；/ 开头的、~ 后面直接跟名字的原样返回', () => {
  assert.equal(expandHome(TILDE, home), home);
  assert.equal(expandHome(`${TILDE}/a/b`, home), path.join(home, 'a', 'b'));
  assert.equal(expandHome('/abs/x', home), '/abs/x');
  assert.equal(expandHome(`${TILDE}other/x`, home), `${TILDE}other/x`);
});

test('[Z-450] denyReadEntryFor：被拦的读落在哪一条里，就给设置里写的原样（~ 不展开）；落在几条里取最里面的；哪条都不落、或不是路径，没有', () => {
  const ssh = make('home', '.ssh');
  const entries = denyReadEntries([TILDE, `${TILDE}/.ssh`, '/elsewhere'], home);
  assert.equal(denyReadEntryFor(path.join(ssh, 'id_ed25519'), entries), `${TILDE}/.ssh`);
  assert.equal(denyReadEntryFor(path.join(home, 'notes.txt'), entries), TILDE);
  assert.equal(denyReadEntryFor(path.join(dataDir, 'x'), entries), undefined);
  assert.equal(denyReadEntryFor('unknown', entries), undefined);
});

test('[Z-450] 设置里写的是符号链接、记录里是真实路径，或者反过来：都认得出是这一条', () => {
  const vault = make('vault');
  const link = path.join(home, 'vault-link');
  fs.symlinkSync(vault, link);
  const entries = denyReadEntries([`${TILDE}/vault-link`], home);
  assert.equal(denyReadEntryFor(path.join(vault, 'a.txt'), entries), `${TILDE}/vault-link`);
  assert.equal(denyReadEntryFor(path.join(link, 'a.txt'), entries), `${TILDE}/vault-link`);
});
