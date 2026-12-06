import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerMacosActivation, type ActivationSource } from '../../src/platform/macos.js';

class FakeApp implements ActivationSource {
  readonly registered: string[] = [];
  #handlers = new Map<string, () => void>();
  on(event: 'activate', listener: () => void): void {
    this.registered.push(event);
    this.#handlers.set(event, listener);
  }
  fire(event: string): void {
    this.#handlers.get(event)?.();
  }
}

// 点程序坞图标回到窗口是 macOS 才有的行为，写在这一个模块里；外壳其余部分（main.ts、shell.ts）不出现这个事件名。
test('macOS 的激活：只登记 activate 一个事件，触发时调用传进来的函数', () => {
  const app = new FakeApp();
  let activations = 0;
  registerMacosActivation(app, () => {
    activations += 1;
  });
  assert.deepEqual(app.registered, ['activate']);
  assert.equal(activations, 0);
  app.fire('activate');
  app.fire('activate');
  assert.equal(activations, 2);
});
