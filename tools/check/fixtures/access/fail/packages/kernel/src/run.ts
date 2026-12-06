// CR-10 (10 SR-30: Only standard input output for this service owner-channel- Yeah, I can touch it.kernel Only readPluginSecret No, no, no, no.use.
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
