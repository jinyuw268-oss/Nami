// Pre-start scan (06 Section 4.5 0 step; 10 SR-56: Only the tokens issued by the product are checked in the command line and environment variable to be given to the subprocess
// (protocol It's...SECRET_PATTERNS Lee.kind Yes product_token Several: login passwords, desktop message badges, device tokens. This is an internal check: they should never have been.
// In the subprocess, there's a sign that the product is missing.
// The only variable that hits is the one, the first parameter, not the value.
import type { LaunchRequest } from '@product/contracts';
import { SECRET_PATTERNS } from '@product/protocol';

const PRODUCT_TOKENS: readonly RegExp[] = SECRET_PATTERNS.filter((pattern) => pattern.kind === 'product_token').map((pattern) => new RegExp(pattern.regex));

const carriesToken = (text: string): boolean => PRODUCT_TOKENS.some((pattern) => pattern.test(text));

/** The hit position.argv The zero is the program itself.*/
export type TokenField = { kind: 'argv'; index: number } | { kind: 'env'; name: string };

/** secret.leak_blocked It's...fieldPath: env.<Variancename > or argv[ < Serial > ]*/
export function fieldPath(field: TokenField): string {
  return field.kind === 'env' ? `env.${field.name}` : `argv[${field.index}]`;
}

export function productTokenFields(request: Pick<LaunchRequest, 'program' | 'args' | 'env'>): TokenField[] {
  const fields: TokenField[] = [];
  [request.program, ...request.args].forEach((arg, index) => {
    if (carriesToken(arg)) fields.push({ kind: 'argv', index });
  });
  for (const [name, value] of Object.entries(request.env).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (carriesToken(value)) fields.push({ kind: 'env', name });
  }
  return fields;
}

function described(field: TokenField): string {
  if (field.kind === 'env') return `环境变量 ${field.name}`;
  return field.index === 0 ? '程序名' : `命令行第 ${field.index} 个参数`;
}

/** Scanning tokens for this product, not started (tool error)secret_in_env). */
export class SecretInEnvError extends Error {
  readonly fields: readonly TokenField[];

  constructor(fields: readonly TokenField[]) {
    super(`没有启动：本产品自己的令牌不该交给子进程，这些位置带着它：${fields.map(described).join('、')}`);
    this.name = 'SecretInEnvError';
    this.fields = fields;
  }
}
