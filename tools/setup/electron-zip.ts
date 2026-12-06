// Remove Electron Condensed packs (11 § 1.2)setup I'm in the same line.tools/package/electron-zip.ts♪ Here's just ♪npm run setup A step.
import { loadBundleConfig, type BundleConfig } from '../package/config.js';
import { curlFetcher, type Fetcher } from '../package/download.js';
import { ensureElectronZip } from '../package/electron-zip.js';
import type { SetupStep } from './index.js';

export function createSetupStep(options: { fetcherFor(config: BundleConfig): Fetcher }): SetupStep {
  return {
    name: 'electron-zip',
    async run(context) {
      const loaded = loadBundleConfig(context.root);
      if (!loaded.ok) return { ok: false, detail: `bundle.json 有问题：${loaded.problems.join('；')}` };
      const result = await ensureElectronZip({ root: context.root, config: loaded.config, downloadDir: context.downloadDir, fetcher: options.fetcherFor(loaded.config), log: context.log });
      if (!result.ok) return { ok: false, detail: result.reason };
      return { ok: true, detail: `${result.downloaded ? '已下载' : '已有'} ${result.zip.file}，SHA-256 相符（${result.zip.sha256.slice(0, 8)}…）` };
    },
  };
}

export const setupStep: SetupStep = createSetupStep({ fetcherFor: (config) => curlFetcher({ curl: config.tools.curl }) });
