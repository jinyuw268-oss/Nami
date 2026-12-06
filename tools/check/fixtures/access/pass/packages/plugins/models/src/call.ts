// SecretStore.use Only plugins/models.
import type { SecretStore } from '@product/contracts';

export async function key(store: SecretStore): Promise<string> {
  return store.use('provider.deepseek');
}
