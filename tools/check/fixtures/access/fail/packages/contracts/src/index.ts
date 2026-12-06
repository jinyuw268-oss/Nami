// 样例里的 SecretStore：只有 check:access 要的三个方法，形状不代表 contracts 的真实声明。
export interface SecretStore {
  use(slot: string): Promise<string>;
  findByDigest(digest: string): Promise<string | undefined>;
  readPluginSecret(plugin: string, key: string): Promise<string>;
}
