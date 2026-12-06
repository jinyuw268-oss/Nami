// E4 Cross-site Test Page (08 § 12)E4;10 SR-06 12 of ST-1.10: Put a page in another source (another port on the loop) and send the page to the machine itself
// Cross-source fetch (No, I don't.,- Yeah Authorization), JSON Write the request.no-cors, form submitted, result written on page (window.__e4 and body It's...data-e4).
// Pages Not Fit Playwright, and you can see the results with another browser.Chrome, Firefox, WebKit Run it all over.
// Forger Host Re-linking with domain names is not done on the page: the former is sent directly by the testing process, while the latter refers other domain names to 127.0.0.1 using the browser's parsing rules (no change)hosts Documentation
import http from 'node:http';

export type E4Outcome = 'blocked' | 'opaque' | `read:${number}`;
export interface E4Result { readonly name: string; readonly outcome: E4Outcome; readonly detail?: string }
export const E4_ATTEMPTS = ['fetch-plain', 'fetch-auth', 'fetch-json-post', 'no-cors-post', 'form-post'] as const;

const FAKE_SESSION = `ses_${'x'.repeat(43)}`;
const TASK_BODY = JSON.stringify({ taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: '跨站建任务', workspace: 'ws', mode: { kind: 'adhoc' } });

/** Page script: target It's the source of the service.http://127.0.0.1: Port). Only with the browser's own interface.*/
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

/** Place this page on a random port of 127.0.0.1 (and different ports of the machine service = different sources).*/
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
