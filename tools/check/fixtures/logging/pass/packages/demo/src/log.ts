// check:logging"No" sample: one of the requested, not the log method, is called the variable.console Name's the one.header. Other fields
interface Logger { info(msg: string, fields?: unknown): void; warn(msg: string, fields?: unknown): void; flush(target: unknown): void }
interface Req { headers: Record<string, string>; url: string; method: string; body: unknown }
declare const log: Logger;
declare const logger: Logger;
declare const req: Req;
declare function send(value: unknown): void;

export function demo(bodyBytes: number, headerCount: number): void {
  const console = { log: (line: string): string => line };
  console.log('这是自己的变量，不是全局的 console');
  log.info('请求', { method: req.method, path: req.url, agent: req.headers['user-agent'], host: req.headers.host });
  log.warn('大小', { bodyBytes, headerCount, keys: Object.keys(req.headers).length });
  logger.info('完成');
  log.flush(req);
  send(req.headers);
  send(req.body);
}
