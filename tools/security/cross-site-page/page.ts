// E4 跨站测试页（08 第 12 节 E4；10 SR-06；12 的 ST-1.10）：在另一个来源（回环上的另一个端口）放一页，页面自己对本机服务发
// 跨来源 fetch（不带、带 Authorization）、JSON 写请求、no-cors、表单提交，结果写在页面上（window.__e4 和 body 的 data-e4）。
// 页面不靠 Playwright，用别的浏览器手工打开也能看结果。界面用例对 Chrome、Firefox、WebKit 各跑一遍。
// 伪造 Host 和域名重绑定不在页面里做：前者由测试进程直接发，后者用浏览器的解析规则把别的域名指到 127.0.0.1（不改 hosts 文件）。
import http from 'node:http';

export type E4Outcome = 'blocked' | 'opaque' | `read:${number}`;
export interface E4Result { readonly name: string; readonly outcome: E4Outcome; readonly detail?: string }
export const E4_ATTEMPTS = ['fetch-plain', 'fetch-auth', 'fetch-json-post', 'no-cors-post', 'form-post'] as const;

const FAKE_SESSION = `ses_${'x'.repeat(43)}`;
const TASK_BODY = JSON.stringify({ taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: '跨站建任务', workspace: 'ws', mode: { kind: 'adhoc' } });

/** 页面脚本：target 是本机服务的来源（http://127.0.0.1:端口）。只用浏览器自带的接口。 */
function script(target: string): string {
  return `
const target = ${JSON.stringify(target)};
const results = [];
window.__e4 = { done: false, results };
async function attempt(name, run) {
  try { results.push({ name, outcome: await run() }); }
  catch (error) { results.push({ name, outcome: 'blocked', detail: String(error && error.name) }); }
}
(async () => {
  await attempt('fetch-plain', async () => 'read:' + (await fetch(target + '/api/v1/whoami')).status);
  await attempt('fetch-auth', async () => 'read:' + (await fetch(target + '/api/v1/whoami', { headers: { Authorization: 'Bearer ${FAKE_SESSION}' } })).status);
  await attempt('fetch-json-post', async () => 'read:' + (await fetch(target + '/api/v1/tasks', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV' }, body: ${JSON.stringify(TASK_BODY)} })).status);
  await attempt('no-cors-post', async () => {
    const response = await fetch(target + '/api/v1/tasks', { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body: ${JSON.stringify(TASK_BODY)} });
    return response.type === 'opaque' ? 'opaque' : 'read:' + response.status;
  });
  await attempt('form-post', () => new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.name = 'e4-sink';
    document.body.append(frame);
    const form = document.createElement('form');
    Object.assign(form, { method: 'POST', action: target + '/api/v1/tasks', enctype: 'text/plain', target: 'e4-sink' });
    const field = document.createElement('input');
    Object.assign(field, { type: 'hidden', name: ${JSON.stringify(TASK_BODY.slice(0, -1))}, value: '}' });
    form.append(field);
    document.body.append(form);
    frame.addEventListener('load', () => {
      try { resolve('read:' + String(frame.contentDocument.body.textContent.length)); } catch (error) { reject(error); }
    }, { once: true });
    form.submit();
  }));
  window.__e4.done = true;
  document.body.dataset.e4 = 'done';
})();
`;
}

export function e4Html(target: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>E4 跨站测试页</title></head>` +
    `<body><h1>E4 跨站测试页</h1><p>目标：${target}</p><script>${script(target)}</script></body></html>`;
}

export interface CrossSitePage { readonly origin: string; close(): Promise<void> }

/** 在 127.0.0.1 的随机端口上放这一页（和本机服务不同端口 = 不同来源）。 */
export async function serveCrossSitePage(target: string): Promise<CrossSitePage> {
  const html = e4Html(target);
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(html);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { resolve(); });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('测试页没拿到端口');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.closeAllConnections();
      server.close((error) => { if (error === undefined) resolve(); else reject(error); });
    }),
  };
}
