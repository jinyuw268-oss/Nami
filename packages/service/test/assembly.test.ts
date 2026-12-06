import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import {
  assemblyOf, parseServiceArgs, planFromWorld, policyBase, productPlugins, ServiceStartError, workspaceChecker, type ProductAssembly, type ServiceArgs,
} from '../src/index.js';

const MANIFEST_PATH = fileURLToPath(new URL('../../../../packaging/macos/platform.json', import.meta.url));
const TMP = fileURLToPath(new URL('../../../../out/tmp/service-assembly/', import.meta.url));

function manifest(): PlatformManifest {
  const checked = parseJson(readFileSync(MANIFEST_PATH, 'utf8'), platformManifest);
  assert.ok(checked.ok);
  return checked.value;
}

const ROOTS = { home: path.join(TMP, 'home'), tmp: path.join(TMP, 'tmp'), dataDir: path.join(TMP, 'data'), appRoot: path.join(TMP, 'app') };
const WHO = { agentId: 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV', rootTaskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV' } as const;
const WORKSPACE = path.join(TMP, 'proj');

const substitute = (list: readonly string[]): string[] =>
  list.map((text) => text.replace('${appRoot}', ROOTS.appRoot).replace('${tmp}', ROOTS.tmp).replace('${home}', ROOTS.home).replace('${dataDir}', ROOTS.dataDir));

test('[P1-13] 组装：policy 的判定视图按平台清单展开路径变量，工作文件夹取根任务的', () => {
  const platform = manifest();
  let port: number | undefined;
  const base = policyBase(
    { platform, roots: ROOTS, endpoints: () => (port === undefined ? [] : [{ host: '127.0.0.1', port }]) },
    () => ({ tasks: { [WHO.rootTaskId]: { root: { workspace: WORKSPACE } } } }),
  );
  const first = base(WHO);
  assert.equal(first.workspace, WORKSPACE);
  assert.equal(first.scratch, path.join(ROOTS.tmp, 'product-scratch', WHO.agentId));
  assert.equal(first.platform, platform.policy);
  assert.deepEqual(first.machine, {
    home: ROOTS.home, dataDir: ROOTS.dataDir, appRoot: ROOTS.appRoot,
    systemWriteProtected: substitute(platform.sandbox.systemWriteProtected), tempWritable: substitute(platform.sandbox.tempWritable),
    selfAppIds: platform.helper.selfAppIds,
  });
  assert.ok(first.machine.systemWriteProtected.includes(ROOTS.appRoot));
  assert.ok(first.machine.tempWritable.includes(ROOTS.tmp));
  assert.equal(first.netAllowAll, false);
  assert.deepEqual(first.productEndpoints, []);
  port = 4321;
  assert.deepEqual(base(WHO).productEndpoints, [{ host: '127.0.0.1', port: 4321 }]);
  assert.throws(() => base({ ...WHO, rootTaskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAW' }), /工作文件夹/);
});

test('[P1-13][Z-485] 判定视图的 netAllowAll 读设置 exec.netAllowAll 的当前值（B4 的推算），没改过是默认的 false', () => {
  let settings: Record<string, { value: unknown }> = {};
  const base = policyBase({ platform: manifest(), roots: ROOTS, endpoints: () => [] }, () => ({ tasks: { [WHO.rootTaskId]: { root: { workspace: WORKSPACE } } }, settings }));
  assert.equal(base(WHO).netAllowAll, false);
  settings = { 'exec.netAllowAll': { value: true } };
  assert.equal(base(WHO).netAllowAll, true);
});

test('[ST-1.6][Z-486] 建任务时的工作文件夹检查：本机位置按平台清单和这一刻的设置拼，exec.denyRead 里的位置算敏感位置', () => {
  const denied = path.join(TMP, 'ws-check');
  const workspace = path.join(denied, 'project');
  fs.mkdirSync(workspace, { recursive: true });
  const check = workspaceChecker(product(ROOTS.appRoot));
  assert.deepEqual(check(workspace, { settings: {} }), { ok: true, real: fs.realpathSync(workspace) });
  assert.deepEqual(check(workspace, { settings: { 'exec.denyRead': { value: [denied] } } }), { ok: false, reason: 'sensitive_location' });
  assert.deepEqual(check(ROOTS.appRoot, { settings: {} }), { ok: false, reason: 'not_a_directory' });
});

function argsWith(): ServiceArgs {
  fs.mkdirSync(path.join(TMP, 'ui'), { recursive: true });
  const parsed = parseServiceArgs(['--data-dir', ROOTS.dataDir, '--platform-manifest', MANIFEST_PATH, '--ui-dir', path.join(TMP, 'ui')], TMP);
  assert.ok(parsed.ok);
  return parsed.args;
}

const product = (appRoot: string): ProductAssembly => ({
  dataDir: ROOTS.dataDir, platform: manifest(), home: ROOTS.home, tmp: ROOTS.tmp, appRoot, env: {}, onWriteFailed: () => undefined, endpoints: () => [],
});
const ids = (a: ProductAssembly): string[] => productPlugins(a).map((p) => p.manifest.id);

const BASE = ['builtin.journal', 'builtin.secrets', 'builtin.models', 'builtin.model-wires'];

test('[P1-13] 生产清单：policy、执行环境、runtime 都在，协作编排在最后', () => {
  assert.deepEqual(ids(product(ROOTS.appRoot)), [...BASE, 'builtin.policy', 'builtin.exec', 'builtin.runtime', 'builtin.orchestrator']);
});

test('[P1-13][Z-480][Z-485] 进程入口：应用目录按入口文件和平台清单的 runtime.service 推，开发入口另给；推不出来就启动失败，不降级', () => {
  const hooks = { onWriteFailed: () => undefined, args: argsWith(), endpoints: () => [] };
  const entryFile = path.join(ROOTS.appRoot, ...manifest().runtime.service.split('/'));
  const machine = { home: ROOTS.home, tmp: ROOTS.tmp, entryFile, env: {} };
  assert.equal(assemblyOf(hooks, machine).appRoot, ROOTS.appRoot);
  const devEntry = path.join(TMP, 'repo', 'packages', 'service', 'dist', 'src', 'entry', 'main.js');
  assert.throws(() => assemblyOf(hooks, { ...machine, entryFile: devEntry }), (error: unknown) => error instanceof ServiceStartError && error.stage === 'assembly' && /应用根/.test(error.message));
  assert.equal(assemblyOf(hooks, { ...machine, entryFile: devEntry, appRoot: path.join(TMP, 'repo') }).appRoot, path.join(TMP, 'repo'));
});


test('[P2-07][Z-397] 装配：deps.plan 从 WorldState.plans 取方案；没有方案 / 版本不对 / 对得上', () => {
  const PLAN = 'pln_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const ROOT = 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const LEAD = 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const item = {
    itemId: 'i1', title: '查', brief: '查官网', assignee: { kind: 'existing', agentId: LEAD },
    layers: ['fs', 'browser'], dependsOn: [], expectedOutputs: [{ key: 'n', name: '笔记', kind: 'file', origin: 'new', required: true }],
    sites: ['example.com'], provider: 'builtin',
  };
  const world = {
    plans: {
      [PLAN]: {
        planId: PLAN, rootTaskId: ROOT, leadAgentId: LEAD,
        latest: { value: { revision: 2, items: [item], by: { kind: 'user' } } },
        confirmedRevision: { value: 2 }, status: { value: 'active' }, leadRevisions: 0, taskOf: {},
      },
    },
  };
  const plan = planFromWorld(() => world);
  assert.deepEqual(plan(PLAN, 2), {
    leadAgentId: LEAD, rootTaskId: ROOT,
    items: [{ itemId: 'i1', sites: ['example.com'], layers: ['fs', 'browser'] }],
  });
  assert.deepEqual(plan(PLAN, 1), { missing: 'revision' });
  assert.deepEqual(plan('pln_01ARZ3NDEKTSV4RRFFQ69G5FAW', 2), { missing: 'plan' });
  assert.deepEqual(planFromWorld(() => ({}))(PLAN, 2), { missing: 'plan' });
  // sites Use default as empty watch without filling in other fields PlanFacts
  const noSites = { ...item }; delete (noSites as { sites?: unknown }).sites;
  const world2 = { plans: { [PLAN]: { ...world.plans[PLAN], latest: { value: { revision: 1, items: [noSites], by: { kind: 'user' } } } } } };
  assert.deepEqual(planFromWorld(() => world2)(PLAN, 1), {
    leadAgentId: LEAD, rootTaskId: ROOT,
    items: [{ itemId: 'i1', sites: [], layers: ['fs', 'browser'] }],
  });
});
