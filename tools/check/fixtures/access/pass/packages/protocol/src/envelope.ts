// It's in the format definition.seq, hash Two keys, but the value is format rather than number, not construction of the envelope.
interface Schema<T> { check(value: unknown): T }
const positive: Schema<number> = { check: (value) => Number(value) };
const hex: Schema<string> = { check: (value) => String(value) };
export const envelopeShape = { seq: positive, hash: hex };
