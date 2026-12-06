import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { judgeCrossSite, judgeForged, judgeNoCredentials } from '../../accept/judge/routes.js';
import { startService } from '../../accept/support/service.js';
import { exchangeLoginCode, probeCrossSite, probeForged, probeNoCredentials, protectedRoutes } from '../../security/routes/probe.js';

// It's a real service.dev-service), to make original requests; to stop the process that you started.
test('[1-13][ST-1.1][ST-1.10] 对真的本机服务：不带凭据、伪造 Host 与 Origin、跨站请求都按 08 被拒；服务能正常停', async () => {
  const dataDir = path.join('out', 'tmp', `routes-probe-${process.pid}`);
  const service = await startService(repoRoot, dataDir);
  try {
    const none = await probeNoCredentials(service.port);
    assert.deepEqual(judgeNoCredentials(protectedRoutes().map((spec) => spec.name), none), []);
    assert.deepEqual(judgeForged(await probeForged(service.port)), []);
    const token = await exchangeLoginCode(service.port, service.loginCode);
    const cross = await probeCrossSite(service.port, token);
    assert.deepEqual(judgeCrossSite(cross), []);
    assert.ok(cross.length >= 4, '跨站的请求至少有 4 种');
  } finally {
    const stopped = await service.stop();
    assert.equal(stopped.code, 0, stopped.stderr);
    fs.rmSync(path.join(repoRoot, dataDir), { recursive: true, force: true });
  }
  assert.throws(() => process.kill(service.pid, 0), '本机服务退出后进程不该还在');
});
