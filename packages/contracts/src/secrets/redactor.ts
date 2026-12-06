// Key desensitization SecretRedactor (10 Section 4.4). Interfaces are 10; the inner realization is provided by the plugin that is the key repository position, as it is the only one holding the key.
import type { JsonValue, RedactionOutlet, SecretLeakBlockedData, SecretSlot } from '@product/protocol';

export interface SecretRedactor {
  /** Key collection or rules change as soon as they are made; no key information is included.*/
  readonly version: string;
  /** Just report, don't change.*/
  check(text: string): SecretHit[];
  redact(text: string, outlet: RedactionOutlet): Redacted<string>;
  /** Walk through every string, with key names.*/
  redactJson(value: JsonValue, outlet: RedactionOutlet): Redacted<JsonValue>;
  /** For current output, see section 4.4 rule 4.*/
  stream(outlet: RedactionOutlet): RedactStream;
}
export interface RedactStream {
  /** Return to the part that has been determined safe and can be released; a small part may be left at the end.*/
  push(chunk: string): string;
  /** The rest of the output is released at the end.*/
  flush(): string;
  readonly hits: SecretHit[];
}
export interface Redacted<T> { value: T; hits: SecretHit[] }
export interface SecretHit {
  /** and secret.leak_blocked It's...kind Same value (%2)stored, product_token). */
  kind: SecretLeakBlockedData['kind'];
  /** kind=stored; never containing value.*/
  slot?: SecretSlot;
  match: 'full' | 'fragment';
  /** Location in original (%1)UTF-16 Subscript) is only used in process, not in event.*/
  start: number; end: number;
}
