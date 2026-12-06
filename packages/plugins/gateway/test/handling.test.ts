import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES } from '@product/protocol';
import { handlingOf } from '../src/index.js';

test('[E-14] 路由的处理方式按表定：08 自己的几条在 gateway 里，别章的交给宿主；每条路由都有归处', () => {
  assert.equal(handlingOf({ name: 'whoami', owner: '08', kind: 'query' }), 'local');
  assert.equal(handlingOf({ name: 'approval.resolve', owner: '05', kind: 'command' }), 'host');
  assert.equal(handlingOf({ name: 'stream.open', owner: '08', kind: 'stream' }), 'stream');
  assert.equal(handlingOf({ name: 'static.get', owner: '08', kind: 'static' }), 'page');
  assert.equal(handlingOf({ name: 'settings.set', owner: '08', kind: 'command' }), 'settings');
  assert.equal(handlingOf({ name: 'pairing.open', owner: '08', kind: 'command' }), 'unsupported');
  assert.equal(handlingOf({ name: 'stream.live', owner: '08', kind: 'command' }), 'unsupported');
  assert.equal(handlingOf({ name: 'plugin.panelFile', owner: '02', kind: 'static' }), 'unsupported');
  assert.deepEqual([...new Set(ROUTES.map(handlingOf))].sort(), ['absent', 'host', 'local', 'page', 'settings', 'stream', 'unsupported']);
});
