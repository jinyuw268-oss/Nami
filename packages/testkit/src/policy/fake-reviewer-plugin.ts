// Sub-plugin entrance: FakeReviewer Register at Extension reviewer above (05 § 11; 02 § 5.1 ), K Put in the double list.
// Only for testing (11 § 3.3 2nd track): This file should not be in the package.
import type { BuiltinPlugin } from '@product/contracts';
import { markTestOnly } from '../accept/test-only.js';
import { FakeReviewer, type ReviewerScript } from './fake-reviewer.js';

markTestOnly('@@test-only@@/fake-reviewer');

export const FAKE_REVIEWER_PLUGIN = 'test.fake-reviewer';

export interface FakeReviewerPluginOptions {
  script: ReviewerScript;
  id?: string;
}

/** With Internal policy (a) The same is true for extension points; policy Location Pick ctx.points ('reviewer')[0](P1-15-1 (Preliminary first)*/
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
