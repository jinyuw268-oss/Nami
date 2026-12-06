// In the sample.SecretStore: Only check:access Three ways. The shape doesn't mean contracts True statement.
export interface SecretStore {
  use(slot: string): Promise<string>;
  findByDigest(digest: string): Promise<string | undefined>;
  readPluginSecret(plugin: string, key: string): Promise<string>;
}
