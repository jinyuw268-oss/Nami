// 启动前扫描（06 第 4.5 节第 0 步；10 SR-56）：要交给子进程的命令行和环境变量里，只查本产品自己签发的令牌
// （protocol 的 SECRET_PATTERNS 里 kind 为 product_token 的几种：登录口令、桌面会话令牌、设备令牌）。这是内部自查：它们本来就不该
// 出现在子进程里，出现了说明本产品自己漏了。不查你保存进本产品的密钥，也不查从你环境里继承来的别的东西（各家都照你配的传）。
// 命中只说是哪个变量、第几个参数，不带值。
import type { LaunchRequest } from '@product/contracts';
import { SECRET_PATTERNS } from '@product/protocol';

const PRODUCT_TOKENS: readonly RegExp[] = SECRET_PATTERNS.filter((pattern) => pattern.kind === 'product_token').map((pattern) => new RegExp(pattern.regex));

const carriesToken = (text: string): boolean => PRODUCT_TOKENS.some((pattern) => pattern.test(text));

/** 命中的位置。argv 的 0 号是程序本身。 */
export type TokenField = { kind: 'argv'; index: number } | { kind: 'env'; name: string };

/** secret.leak_blocked 的 fieldPath：env.<变量名> 或 argv[<序号>]。 */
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

/** 扫到本产品的令牌，没有启动（工具错误 secret_in_env）。 */
export class SecretInEnvError extends Error {
  readonly fields: readonly TokenField[];

  constructor(fields: readonly TokenField[]) {
    super(`没有启动：本产品自己的令牌不该交给子进程，这些位置带着它：${fields.map(described).join('、')}`);
    this.name = 'SecretInEnvError';
    this.fields = fields;
  }
}
