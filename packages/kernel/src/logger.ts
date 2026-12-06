// Logger（02 第 5.4 节 PluginContext.log；11 第 2.4 节）：每行一个 JSON（ts、level、plugin、msg、fields），写日志文件，不进执行记录。
// 写之前整行过 SecretRedactor 的 log 出口（10 第 4.4 节）。执行记录排在密钥库前面启动（02 第 7.2 节），密钥库就位之前
// 只按本产品令牌的模式隐去，已保存密钥的匹配等密钥库起来再加。
import type { Clock, Logger, LogLevel, SecretRedactor } from '@product/contracts';
import { SECRET_PATTERNS, type JsonValue, type PluginId } from '@product/protocol';

const PRODUCT_TOKEN = new RegExp(SECRET_PATTERNS.filter((p) => p.kind === 'product_token').map((p) => `(?:${p.regex})`).join('|'), 'g');
const TOKEN_MASK = '[已隐去：本产品令牌]';

function maskTokens(value: JsonValue): JsonValue {
  if (typeof value === 'string') return value.replace(PRODUCT_TOKEN, TOKEN_MASK);
  if (Array.isArray(value)) return value.map(maskTokens);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskTokens(v)]));
  return value;
}

export interface LogSink { write(line: string): void }

export interface LoggerOptions {
  plugin: PluginId;
  clock: Clock;
  sink: LogSink;
  /** 每写一行取一次：密钥库启动后才有。 */
  redactor?: () => SecretRedactor | undefined;
  /** 写日志本身出错时；日志写不进去不该让调用方跟着失败。标准输入输出只许在 access.json 列的位置碰（CR-10），所以由装配根决定报到哪里。 */
  onSinkError: (error: Error) => void;
}

type Fields = Readonly<Record<string, JsonValue>>;

export function createLogger(opts: LoggerOptions): Logger {
  const onSinkError = opts.onSinkError;
  const emit = (level: LogLevel, msg: string, fields: Fields | undefined): void => {
    const record: Record<string, JsonValue> = { ts: opts.clock.now(), level, plugin: opts.plugin, msg };
    if (fields !== undefined) record['fields'] = { ...fields };
    const redactor = opts.redactor?.();
    const safe = redactor === undefined ? maskTokens(record) : redactor.redactJson(record, 'log').value;
    try {
      opts.sink.write(JSON.stringify(safe));
    } catch (error) {
      onSinkError(error instanceof Error ? error : new Error(String(error)));
    }
  };
  return {
    debug: (msg, fields) => emit('debug', msg, fields),
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
  };
}
