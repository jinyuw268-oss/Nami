// @product/secrets：密钥库（00 第 4.1 节；03 第 9 节、10 第 4 节）。createSecrets 给出 secrets 位置的担任者（SecretStore & SecretRedactor）。
export { createSecrets, type SecretsOptions } from './store.js';
export { SecretMatcher, type Hit, type MatchStream } from './matcher.js';
export { envSource, keyFileSource, localFileSource, type KeyLoad, type KeySource, type RandomBytes } from './master-key.js';
export { Vault, type VaultHealth, type VaultOptions } from './vault.js';
export { secretsPlugin } from './plugin.js';
