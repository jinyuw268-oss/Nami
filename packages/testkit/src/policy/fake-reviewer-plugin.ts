// 替身代审插件入口：FakeReviewer 登记在扩展点 reviewer 上（05 第 11 节；02 第 5.1 节），K 列进替身清单。
// 只给测试用（11 第 3.3 节第二道查法）：打包产物里不该出现这个文件。
import type { BuiltinPlugin } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { FakeReviewer, type ReviewerScript } from './fake-reviewer.js';

markTestOnly('@@test-only@@/fake-reviewer');

export const FAKE_REVIEWER_PLUGIN = 'test.fake-reviewer';

export interface FakeReviewerPluginOptions {
  script: ReviewerScript;
  id?: string;
}

/** 与内置 policy 一样只登记扩展点；policy 位置取 ctx.points('reviewer')[0]（P1-15-1 暂定取第一个）。 */
export function fakeReviewerPlugin(opts: FakeReviewerPluginOptions): BuiltinPlugin & { readonly reviewer: () => FakeReviewer } {
  const reviewer = new FakeReviewer(opts.script, opts.id === undefined ? {} : { id: opts.id });
  return {
    manifest: {
      manifestVersion: 1,
      id: FAKE_REVIEWER_PLUGIN,
      version: '0.1.0',
      name: '替身代审',
      description: '按脚本给批准或拒绝的模型代审，只给测试用',
      engines: { host: '^1.0', protocol: [1] },
      requires: [],
      contributes: [{ kind: 'point', point: 'reviewer', id: reviewer.id, version: 1, title: '替身代审' }],
      capabilities: [],
    },
    async start(ctx) {
      if (!ctx.provide('reviewer', reviewer, reviewer.id)) ctx.log.warn(`代审 ${reviewer.id} 没登记上`);
    },
    reviewer: () => reviewer,
  };
}
