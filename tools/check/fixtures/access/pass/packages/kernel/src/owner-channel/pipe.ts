// 本人确认通道读写标准输入输出；kernel 可以 readPluginSecret。
import type { SecretStore } from '@product/contracts';

export function send(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function listen(): void {
  process.stdin.on('data', () => undefined);
}

export async function pluginSecret(store: SecretStore): Promise<string> {
  return store.readPluginSecret('p.x', 'k');
}
