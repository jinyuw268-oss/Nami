// CR-10（10 SR-30）：本机服务的标准输入输出只有 owner-channel 能碰；kernel 只许 readPluginSecret，不许 use。
import { stderr } from 'node:process'; // expect: CR-10
import type { SecretStore } from '@product/contracts';

export function say(text: string): void {
  process.stdout.write(text); // expect: CR-10
  globalThis.process.stderr.write(text); // expect: CR-10
}

const { stdin } = process; // expect: CR-10

export async function boot(store: SecretStore): Promise<unknown> {
  await store.readPluginSecret('p.x', 'k');
  await store.use('slot'); // expect: CR-10
  return [stdin, stderr];
}
