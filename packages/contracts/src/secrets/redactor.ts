// 密钥脱敏 SecretRedactor（10 第 4.4 节）。接口归 10；内置实现由担任“密钥库”位置的插件提供，因为只有它握有密钥值。
import type { JsonValue, RedactionOutlet, SecretLeakBlockedData, SecretSlot } from '@product/protocol';

export interface SecretRedactor {
  /** 密钥集合或规则一变就变；不含任何密钥信息。 */
  readonly version: string;
  /** 只报告，不改动。 */
  check(text: string): SecretHit[];
  redact(text: string, outlet: RedactionOutlet): Redacted<string>;
  /** 遍历每个字符串，含键名。 */
  redactJson(value: JsonValue, outlet: RedactionOutlet): Redacted<JsonValue>;
  /** 流式输出用，见 10 第 4.4 节规则 4。 */
  stream(outlet: RedactionOutlet): RedactStream;
}
export interface RedactStream {
  /** 返回已确定安全、可以放出的部分；结尾可能留下一小段。 */
  push(chunk: string): string;
  /** 输出结束时放出余下的部分。 */
  flush(): string;
  readonly hits: SecretHit[];
}
export interface Redacted<T> { value: T; hits: SecretHit[] }
export interface SecretHit {
  /** 与 secret.leak_blocked 的 kind 同一份取值（stored、product_token）。 */
  kind: SecretLeakBlockedData['kind'];
  /** kind=stored 时是哪个密钥位（03 第 9.3 节）；永远不含值。 */
  slot?: SecretSlot;
  match: 'full' | 'fragment';
  /** 原文里的位置（UTF-16 下标），只在进程内用，不写进事件。 */
  start: number; end: number;
}
