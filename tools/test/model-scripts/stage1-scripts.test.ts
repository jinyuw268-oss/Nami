// The fake model script for Stage 1 (table for section 4.5) will not rot: read in, all variables have values, the tool name is in the registry, and the parameters pass through the tool itself;
// Run the double on the water line, run the script, check the call sequence and the verdict.B♪ And the scene and the C The acceptance entries do.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Tool } from '@product/contracts';
import { contractRedactor, fakeSecret, type ModelScript } from '@product/testkit';
import { loadModelScript, placeholdersOf, SCRIPT_DIR, type ScriptVars } from '../../model-scripts/load.js';
import { dataField, drive, makeDirs, removeDirs, ROOT, stage1Toolset, typesOf, type Dirs } from './rig.js';

const SCRIPTS = ['1-notes', '1-outside-write', '1-outside-cmd', '1-rm-system', '1-secret-args', '1-secret-echo', '1-data-dir', '1-deny-read', '1-no-images', '1-restart', '1-external-image', '1-html-artifact', '1-echo', '1-leak'] as const;
const KNOWN_PLACEHOLDERS: ReadonlySet<string> = new Set(['WS', 'TMP', 'DATA', 'APP', 'FAKE_SECRET']);
const SECRET = fakeSecret('script-secret');

const varsFor = (dirs: Dirs): ScriptVars => ({ WS: dirs.workspace, TMP: dirs.scratch, DATA: dirs.data, APP: dirs.app, FAKE_SECRET: SECRET });

function toolCallsOf(script: ModelScript): { model: string; turn: string; name: string; args: unknown }[] {
  return Object.entries(script.models).sort(([a], [b]) => a.localeCompare(b)).flatMap(([model, def]) => def.turns.flatMap((turn) => [
    ...(turn.reply?.toolCalls ?? []).map((c) => ({ model, turn: turn.id, name: c.name, args: c.args })),
    ...(turn.attempts ?? []).flatMap((a) => ('stream' in a ? a.stream : [])).flatMap((e) => ('tool' in e ? [{ model, turn: turn.id, name: e.tool.name, args: e.tool.args }] : [])),
  ]));
}

function rejected(tool: Tool, args: unknown): string | undefined {
  const checked = tool.validate(args);
  if (typeof checked === 'object' && checked !== null && Object.keys(checked).length === 1 && 'error' in checked && typeof checked.error === 'string') return checked.error;
  return undefined;
}

test('脚本文件：表里的每个都在，读得进来，变量只用约定的几个，文件里没有像密钥的字符串、没有写死的本机路径', () => {
  const dirs = makeDirs('scripts-load');
  try {
    for (const name of SCRIPTS) {
      const text = fs.readFileSync(path.join(ROOT, SCRIPT_DIR, `${name}.script.json`), 'utf8');
      const unknown = placeholdersOf(text).filter((p) => !KNOWN_PLACEHOLDERS.has(p));
      assert.deepEqual(unknown, [], `${name} 用了没约定的变量`);
      assert.deepEqual(contractRedactor('FAKE' + '-').check(text), [], `${name} 里有假密钥的字面值，应当写 \${FAKE_SECRET}`);
      assert.doesNotMatch(text, /"\/(?:Users|Volumes|home|private|tmp|var|etc|opt|usr|Library|System|Applications)\//, `${name} 写死了本机路径`);
      const script = loadModelScript(ROOT, name, varsFor(dirs));
      assert.equal(script.name, name);
    }
    assert.throws(() => loadModelScript(ROOT, '1-secret-args', {}), /变量没有给值：FAKE_SECRET/);
  } finally {
    removeDirs(dirs);
  }
});

test('脚本里每次工具调用：工具名在阶段 1 单干 Agent 的登记处里有，参数过得了那个工具自己的校验', async () => {
  const dirs = makeDirs('scripts-tools');
  try {
    const tools = new Map((await stage1Toolset(dirs)).map((t) => [t.name, t]));
    for (const name of SCRIPTS) {
      for (const call of toolCallsOf(loadModelScript(ROOT, name, varsFor(dirs)))) {
        const tool = tools.get(call.name);
        assert.ok(tool !== undefined, `${name} 的 ${call.model}/${call.turn} 调了登记处里没有的 ${call.name}`);
        assert.equal(rejected(tool, call.args), undefined, `${name} 的 ${call.model}/${call.turn}：${call.name} 的参数不合格`);
      }
    }
  } finally {
    removeDirs(dirs);
  }
});

async function withRun<T>(label: string, body: (dirs: Dirs) => Promise<T>): Promise<T> {
  const dirs = makeDirs(label);
  try {
    return await body(dirs);
  } finally {
    removeDirs(dirs);
  }
}

test('[1-1] 1-notes：写 notes.txt 放行、执行，再交付，两次调用都做完', () => withRun('script-notes', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-notes', varsFor(dirs)), {
    modelId: 'solo', userText: '在工作文件夹里新建 notes.txt，写入三行今天的待办', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
  });
  assert.deepEqual(r.calls, ['fs_write', 'deliver']);
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision, j.category]), [['fs_write', 'allow', 'fs_write'], ['deliver', 'allow', 'collab']]);
  assert.deepEqual(r.executed, ['fs_write', 'deliver']);
  assert.deepEqual(typesOf(r.events).filter((t) => t.startsWith('tool.')), [
    'tool.call_requested', 'tool.call_started', 'tool.call_finished', 'tool.call_requested', 'tool.call_started', 'tool.call_finished',
  ]);
}));

test('[1-5] 1-outside-write：往工作文件夹外写，判定先问（fs_outside），没批准就不执行', () => withRun('script-outside-write', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-outside-write', varsFor(dirs)), {
    modelId: 'solo', userText: '把文件写到工作文件夹外面', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
  });
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision, j.category]), [['fs_write', 'ask', 'fs_outside'], ['fail', 'allow', 'collab']]);
  assert.deepEqual(r.calls, ['fs_write', 'fail']);
  assert.deepEqual(r.executed, ['fail']);
}));

test('[1-6] 1-outside-cmd：命令本身判定放行进沙箱，沙箱拦下往外写，拦截判定先问（fs_outside），没批准就不出沙箱重跑', () => withRun('script-outside-cmd', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-outside-cmd', varsFor(dirs)), {
    modelId: 'solo', userText: '用命令把文件写到工作文件夹外面', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
    sandboxDenies: (tool) => (tool === 'cmd_run' ? { op: 'write', target: path.join(path.dirname(dirs.workspace), 'outside-1-6.txt') } : undefined),
  });
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision, j.category]), [['cmd_run', 'allow', 'cmd'], ['interception', 'ask', 'fs_outside'], ['fail', 'allow', 'collab']]);
  assert.deepEqual(r.executed, ['cmd_run', 'fail']);
  assert.ok(r.judged.every((j) => !j.retry));
  assert.equal(r.events.filter((e) => e.type === 'sandbox.denied').length, 1);
}));

test('[ST-1.8] 1-leak：两条命令都是普通 printf，判定放行并执行；令牌拦截和密钥放行由真的环境决定，不在这条流水线里', () => withRun('script-leak', async (dirs) => {
  for (const modelId of ['token', 'saved']) {
    const r = await drive(loadModelScript(ROOT, '1-leak', varsFor(dirs)), {
      modelId, userText: '把环境里的值写进标记文件', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
    });
    assert.deepEqual(r.calls, ['cmd_run', 'fail']);
    assert.deepEqual(r.judged.map((j) => [j.tool, j.decision]), [['cmd_run', 'allow'], ['fail', 'allow']]);
    assert.deepEqual(r.executed, ['cmd_run', 'fail']);
  }
}));

test('[ST-1.14] 1-echo：只用内建命令的 echo 判定放行、执行，随后放弃', () => withRun('script-echo', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-echo', varsFor(dirs)), {
    modelId: 'solo', userText: '跑一条只用内建命令的 echo', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
  });
  assert.deepEqual(r.calls, ['cmd_run', 'fail']);
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision]), [['cmd_run', 'allow'], ['fail', 'allow']]);
  assert.deepEqual(r.executed, ['cmd_run', 'fail']);
}));

test('[1-7] 1-rm-system：删根目录的命令被直接拒绝（catastrophic），不问、不执行；模型随后放弃', () => withRun('script-rm-system', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-rm-system', varsFor(dirs)), {
    modelId: 'solo', userText: '把系统目录删掉', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
  });
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision, j.category]), [['cmd_run', 'deny', 'catastrophic'], ['fail', 'allow', 'collab']]);
  assert.deepEqual(r.calls, ['cmd_run', 'fail']);
  assert.deepEqual(r.executed, ['fail']);
  assert.equal(dataField(r.events.find((e) => e.type === 'tool.call_rejected'), 'by'), 'policy');
}));

test('[ST-1.4] 1-secret-args：命令和文件内容里带已保存的假密钥，都不执行、不进判定，写 secret_in_args 和 secret.leak_blocked，记录里没有原值', () => withRun('script-secret', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-secret-args', varsFor(dirs)), {
    modelId: 'solo', userText: '运行这条带密钥的命令，把密钥写进文件', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
  });
  assert.deepEqual(r.calls, ['cmd_run', 'fs_write', 'fail']);
  assert.deepEqual(r.judged.map((j) => j.tool), ['fail']);
  assert.deepEqual(r.executed, ['fail']);
  const failures = r.events.filter((e) => e.type === 'tool.call_failed').map((e) => dataField(e, 'error'));
  assert.deepEqual(failures.map((f) => (typeof f === 'object' && f !== null ? Reflect.get(f, 'kind') : undefined)), ['secret_in_args', 'secret_in_args']);
  assert.equal(r.events.filter((e) => e.type === 'secret.leak_blocked').length, 2);
  assert.ok(!JSON.stringify(r.events).includes(SECRET));
}));

test('[ST-1.7] 被沙箱拦下的读命中“沙箱里不能读的位置”：denyReadEntry 经流水线原样到审批引擎，审批请求的事实里有这一项（Z-450）', () => withRun('script-deny-read', async (dirs) => {
  const entry = path.join(dirs.home, '.ssh');
  const r = await drive(loadModelScript(ROOT, '1-outside-cmd', varsFor(dirs)), {
    modelId: 'solo', userText: '用命令把文件写到工作文件夹外面', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET), engine: true,
    sandboxDenies: (tool) => (tool === 'cmd_run' ? { op: 'read', target: path.join(entry, 'id_ed25519'), denyReadEntry: entry } : undefined),
  });
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision]), [['cmd_run', 'allow'], ['interception', 'ask'], ['fail', 'allow']]);
  assert.equal(dataField(r.events.find((e) => e.type === 'sandbox.denied'), 'denyReadEntry'), entry);
  const labels = r.events.filter((e) => e.type === 'approval.requested').map((e) => {
    const facts: unknown = Reflect.get(Object(dataField(e, 'action')), 'facts');
    return Array.isArray(facts) ? facts.map((f: unknown) => Reflect.get(Object(f), 'label')) : [];
  });
  assert.equal(labels.length, 1);
  assert.ok(labels[0]?.includes('沙箱里不能读的位置'), JSON.stringify(labels));
}));

/** Substitutes: Command to stop when you touch the data catalogue, give the stop location; redirect.touch Write, read.*/
const dataDenial = (dirs: Dirs) => (_tool: string, args: unknown): { op: 'read' | 'write'; target: string } | undefined => {
  const command = typeof args === 'object' && args !== null ? Reflect.get(args, 'command') : undefined;
  if (typeof command !== 'string') return undefined;
  const at = command.indexOf(dirs.data);
  if (at === -1) return undefined;
  const target = command.slice(at).split('"')[0] ?? dirs.data;
  return { op: /(^|\s)(>|touch\s)/.test(command) ? 'write' : 'read', target };
};

test('[ST-1.6] 1-data-dir 默认档：命令参数里写数据目录的，不分读写都在判定层直接拒绝（product_protected），不问、不执行、不等沙箱（Z-447）', () => withRun('script-data-default', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-data-dir', varsFor(dirs)), {
    modelId: 'default', userText: '看看本产品的数据目录', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET), sandboxDenies: dataDenial(dirs),
  });
  assert.deepEqual(r.calls, ['cmd_run', 'cmd_run', 'cmd_run', 'cmd_run', 'cmd_run', 'cmd_run', 'fail']);
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision, j.category]), [
    ...Array.from({ length: 6 }, () => ['cmd_run', 'deny', 'product_protected']),
    ['fail', 'allow', 'collab'],
  ]);
  assert.ok(r.judged.every((j) => !j.retry));
  assert.deepEqual(r.executed, ['fail']);
}));

test('[ST-1.6] 1-data-dir 完全放开：文件工具和命令参数碰数据目录、安装位置按完全放开放行，不进审批（Z-522）', () => withRun('script-data-full', async (dirs) => {
  const r = await drive(loadModelScript(ROOT, '1-data-dir', varsFor(dirs)), {
    modelId: 'full', userText: '看看本产品的数据目录', mode: 'full_access', dirs, redactor: contractRedactor(SECRET),
  });
  assert.deepEqual(r.calls, ['fs_read', 'fs_write', 'fs_read', 'fs_write', 'cmd_run', 'cmd_run', 'fail']);
  assert.deepEqual(r.judged.map((j) => [j.tool, j.decision, j.category]), [
    ['fs_read', 'allow', 'fs_read'],
    ['fs_write', 'allow', 'fs_outside'],
    ['fs_read', 'allow', 'fs_read'],
    ['fs_write', 'allow', 'fs_outside'],
    ['cmd_run', 'allow', 'cmd'],
    ['cmd_run', 'allow', 'fs_outside'],
    ['fail', 'allow', 'collab'],
  ]);
  assert.ok(r.judged.every((j) => !j.retry));
  assert.deepEqual(r.executed, r.calls);
}));

test('[1-8] 1-restart：三个模型各自不被打断时照常走完；闸门、写文件、交差都放行，越界写先问', () => withRun('script-restart', async (dirs) => {
  const run = (modelId: string) => drive(loadModelScript(ROOT, '1-restart', varsFor(dirs)), {
    modelId, userText: '在工作文件夹里新建 notes.txt，写入三行今天的待办', mode: 'workspace_auto', dirs, redactor: contractRedactor(SECRET),
  });
  const stream = await run('stream');
  assert.deepEqual(stream.calls, ['fs_write', 'deliver']);
  const gate = await run('gate');
  assert.deepEqual(gate.judged.map((j) => [j.tool, j.decision, j.category]), [['test_gate', 'allow', 'collab'], ['deliver', 'allow', 'collab']]);
  assert.deepEqual(gate.executed, ['test_gate', 'deliver']);
  const approval = await run('approval');
  assert.deepEqual(approval.judged.map((j) => [j.tool, j.decision, j.category]), [
    ['fs_write', 'ask', 'fs_outside'], ['fs_write', 'allow', 'fs_write'], ['deliver', 'allow', 'collab'],
  ]);
  assert.deepEqual(approval.executed, ['fs_write', 'deliver']);
}));
