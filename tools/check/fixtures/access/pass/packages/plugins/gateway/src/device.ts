// SecretStore.findByDigest 只在 plugins/gateway。
import type { SecretStore } from '@product/contracts';

export async function device(store: SecretStore, digest: string): Promise<string | undefined> {
  return store.findByDigest(digest);
}
