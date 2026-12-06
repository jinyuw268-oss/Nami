// 代审替身分区（阶段 2 P2-11；11 第 5.4 节）。
export {
  FakeReviewer, loadReviewerScript,
  type FakeReviewerOptions, type ReviewerAnswer, type ReviewerAnswerWhen, type ReviewerScript,
} from './fake-reviewer.js';
export { FAKE_REVIEWER_PLUGIN, fakeReviewerPlugin, type FakeReviewerPluginOptions } from './fake-reviewer-plugin.js';
