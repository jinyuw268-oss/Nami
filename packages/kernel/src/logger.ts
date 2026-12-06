// Logger (02 Section 5.4 PluginContext.log; Section 2.4: one per line JSON (ts, level, plugin, msg, fields), write log files, not in the execution record.
// I've been through it before.SecretRedactor It's...log Export (10 Section 4.4). Enforcement record is set to start in front of key library (02 Section 7.2) before key library is in position
// Just hide in this product token, and then add to the key library with the key matching saved.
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
  /** Take every line: the key library is not active until it is.*/
  redactor?: () => SecretRedactor | undefined;
  /** Error writing the log itself; failure to include the log should not cause the caller to follow failure. Standard input output is only allowed in access.json Column position bump (in %2)CR-10 So where to report from the assembly roots.*/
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
