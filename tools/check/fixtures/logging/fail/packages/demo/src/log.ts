// check:logging"Recomplaint" sample.CR-13;10 SR-79).
interface Logger { info(msg: string, fields?: unknown): void; warn(msg: string, fields?: unknown): void; error(msg: string, fields?: unknown): void; debug(msg: string, fields?: unknown): void }
type ForwardedInput =
  | { kind: 'key'; type: 'down' | 'up'; key: string; code: string; modifiers: string[] }
  | { kind: 'ime'; type: 'update' | 'commit'; text: string };
interface Req { headers: Record<string, string>; url: string; method: string; body: unknown }
declare const log: Logger;
declare const ctx: { log: Logger };
declare const req: Req;
declare const headers: { get(name: string): string | null };
declare const input: ForwardedInput[];

export function demo(out: Logger, request: Req, body: unknown, cookies: string): void {
  console.log('启动'); // expect: CR-13
  globalThis.console.error('出错'); // expect: CR-13
  const { warn } = console; // expect: CR-13
  warn('借来的 console 方法');
  log.info('请求', req.headers); // expect: CR-13
  ctx.log.warn('请求', { headers: req.headers }); // expect: CR-13
  log.error(JSON.stringify(request)); // expect: CR-13
  log.debug(`鉴权 ${req.headers.authorization}`); // expect: CR-13
  log.info('鉴权', headers.get('Authorization')); // expect: CR-13
  log.info('鉴权', req.headers['authorization']); // expect: CR-13
  out.info('cookie', { cookies }); // expect: CR-13
  log.info('输入', body); // expect: CR-13
  log.info('输入', { events: input }); // expect: CR-13
  log.info('输入', req.body); // expect: CR-13
  log.info('请求', ...[req]); // expect: CR-13
}
