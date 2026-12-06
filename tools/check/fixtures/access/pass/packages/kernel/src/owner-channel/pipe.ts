// (a) Personal confirmation of the standard input output for channel reading and writing; kernel Yeah.readPluginSecret.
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
