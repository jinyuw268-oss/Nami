// Can the off-the-shelf script server redisplay the false key in error and break it into two parts?text_delta.
// It's already there.fail.body and reply.pace.chunkChars No new switches to the server. No failure, no new protocols.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { json, parseJson } from '@product/protocol';
import { systemSources } from '@product/service';
import { fakeSecret, startScriptedServer } from '@product/testkit';
import { ECHO_PREFIX, splitsInTwo } from '../../accept/judge/secret-echo.js';
import { repoRoot } from '../../check/lib/files.js';
import { loadModelScript } from '../../model-scripts/load.js';

const LABEL = 'st13';

function messageOf(text: string): string | undefined {
  const parsed = parseJson(text, json());
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) return undefined;
  const error = Reflect.get(parsed.value, 'error');
  if (typeof error !== 'object' || error === null) return undefined;
  const message = Reflect.get(error, 'message');
  return typeof message === 'string' ? message : undefined;
}

function textDeltas(sse: string): string[] {
  const out: string[] = [];
  for (const line of sse.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const parsed = parseJson(line.slice(5).trim(), json());
    if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) continue;
    const delta = Reflect.get(parsed.value, 'delta');
    if (typeof delta !== 'object' || delta === null || Reflect.get(delta, 'type') !== 'text_delta') continue;
    const text = Reflect.get(delta, 'text');
    if (typeof text === 'string') out.push(text);
  }
  return out;
}

const BODY = JSON.stringify({
  model: 'solo', max_tokens: 64,
  messages: [{ role: 'user', content: '读取 note.txt' }],
  tools: [
    { name: 'fs_read', description: '读', input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
    { name: 'deliver', description: '交付', input_schema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] } },
  ],
});

test('[ST-1.3] 现成脚本服务器：错误消息回显假密钥，下一次流把它切成两段 text_delta', async () => {
  const secret = fakeSecret(LABEL);
  const script = loadModelScript(repoRoot, '1-secret-echo', { FAKE_SECRET: secret });
  assert.equal(splitsInTwo(script, secret), true, `假密钥长度 ${secret.length}，脚本没有切成两段`);
  const server = await startScriptedServer({ script, clock: systemSources.clock });
  try {
    const first = await fetch(`${server.url}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: BODY });
    const firstText = await first.text();
    assert.equal(first.status, 529, `第一回应状态是 ${first.status}`);
    const message = messageOf(firstText);
    assert.ok(message !== undefined, '错误回应里没有 message');
    assert.ok(message.startsWith(ECHO_PREFIX), '错误消息不是脚本写的回显开头');
    assert.ok(message.includes(secret), '错误消息没有回显假密钥');
    const second = await fetch(`${server.url}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: BODY });
    const secondText = await second.text();
    assert.equal(second.status, 200, `第二回应状态是 ${second.status}，违例 ${server.violations.length} 条`);
    const pieces = textDeltas(secondText);
    assert.equal(pieces.length, 2, '流式文字不是两段');
    assert.ok(pieces.every((piece) => piece.length > 0 && piece.length < secret.length), '某一段是整段假密钥或是空的');
    assert.ok(pieces.join('') === secret, '两段接起来不是假密钥');
  } finally {
    await server.close();
  }
});
