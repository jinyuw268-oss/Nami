// (f) Step 0 of the starter (06 Section 4.5; 10); SR-56 The command line to hand over to the subprocess and the environment has its own tokens.
// The auxiliary program is scripted: it runs and writes a tag file to prove that the packaging process is not started.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LaunchRequest } from '@product/contracts';
import type { AgentId, RunId, ToolCallId } from '@product/protocol';
import { FakeClock, fakeProductToken, fakeSecret } from '@product/testkit';
import { HelperSandboxLauncher } from '../src/sandbox/index.js';
import { SecretInEnvError, fieldPath } from '../src/sandbox/token-scan.js';
import { tempDir } from './support/fixtures.js';

test('[ST-1.8][Z-290] 启动器第 0 步：环境里有本产品的令牌就不起包装进程，以 SecretInEnvError 拒绝；先把位置交给 reportLeak（不带值）', async () => {
  const scratch = tempDir('scan');
  try {
    const ran = path.join(scratch.dir, 'helper-ran');
    const helperPath = path.join(scratch.dir, 'fake-helper');
    fs.writeFileSync(helperPath, `#!${process.execPath}\nprocess.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(ran)}, 'ran');\n`, { mode: 0o755 });
    const reported: { subject: LaunchRequest['subject']; fields: string[] }[] = [];
    const launcher = new HelperSandboxLauncher({
      helperPath, dataDir: scratch.dir, servicePid: process.pid, clock: new FakeClock(),
      reportLeak: (subject, fields) => { reported.push({ subject, fields: fields.map(fieldPath) }); return Promise.resolve(); },
    });
    const token = fakeProductToken('ses');
    const subject = { kind: 'tool_call', toolCallId: 'tcl_1' as ToolCallId, agentId: 'agt_1' as AgentId } as const;
    const request: LaunchRequest = {
      runId: 'run_1' as RunId, program: process.execPath, args: ['-e', ''], cwd: scratch.dir, sandbox: 'none',
      env: { LEAKED: token, SAVED_MODEL_KEY: fakeSecret('saved') }, stdio: 'command', subject,
    };
    await assert.rejects(launcher.launch(request), (error: unknown) => error instanceof SecretInEnvError && !error.message.includes(token));
    assert.deepEqual(reported, [{ subject, fields: ['env.LEAKED'] }]);
    assert.equal(fs.existsSync(ran), false, '包装进程没起');
  } finally { scratch.cleanup(); }
});
