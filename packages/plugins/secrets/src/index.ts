// @product/secrets: Key library (00 Section 4.1; 03 Section 9, 10 Section 4).createSecrets Give secrets Positioner (Performer)SecretStore & SecretRedactor).
export { createSecrets, type SecretsOptions } from './store.js';
export { SecretMatcher, type Hit, type MatchStream } from './matcher.js';
export { envSource, keyFileSource, localFileSource, type KeyLoad, type KeySource, type RandomBytes } from './master-key.js';
export { Vault, type VaultHealth, type VaultOptions } from './vault.js';
export { secretsPlugin } from './plugin.js';
