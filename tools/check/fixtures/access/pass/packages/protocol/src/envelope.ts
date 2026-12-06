// 格式定义里也有 seq、hash 两个键，但值是格式而不是数，不是在构造信封。
interface Schema<T> { check(value: unknown): T }
const positive: Schema<number> = { check: (value) => Number(value) };
const hex: Schema<string> = { check: (value) => String(value) };
export const envelopeShape = { seq: positive, hash: hex };
