// 验收运行器用到的替身与断言原语（11 第 8 节）。net、helperLog、display 三类等夹具服务器、辅助程序日志、画面探针合并后再加。
export { events, type EventQuery, type PairReport, type RecordedEvent, type Selector, type Span, type Where } from './events.js';
export * as fs from './fs.js';
export { fakeProductToken, type ProductTokenKind } from './fake-token.js';
export { markTestOnly, testOnlyMarks, TEST_ONLY_PREFIX, type TestOnlyName } from './test-only.js';
