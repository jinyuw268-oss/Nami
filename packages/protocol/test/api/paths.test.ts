import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPath, matchPath, matchRoute, pathParamNames, ROUTES, urlPathOf, type RouteMatch } from '../../src/index.js';
import { rng, type Rng } from '../support/random.js';

function found(match: RouteMatch): { name: string; params: Record<string, string> } | undefined {
  return match.kind === 'found' ? { name: match.route.name, params: match.params } : undefined;
}

test('路径模板：{名字} 是一段，{名字…} 是余下的全部；名字按出现顺序', () => {
  assert.deepEqual(pathParamNames('/api/v1/approvals/{approvalId}/resolve'), ['approvalId']);
  assert.deepEqual(pathParamNames('/plugin-ui/{pluginId}/{version}/{path…}'), ['pluginId', 'version', 'path']);
  assert.deepEqual(pathParamNames('/api/v1/whoami'), []);
  assert.throws(() => pathParamNames('api/v1'), /模板/);
  assert.throws(() => pathParamNames('/a/{rest…}/b'), /模板/);
  assert.throws(() => pathParamNames('/a/{x y}'), /模板/);
});

test('拼路径：逐段编码，缺参数或参数为空是调用方的缺陷', () => {
  assert.equal(buildPath('/api/v1/approvals/{approvalId}/resolve', { approvalId: 'apr_1' }), '/api/v1/approvals/apr_1/resolve');
  assert.equal(buildPath('/api/v1/settings/{key}', { key: 'lan.port' }), '/api/v1/settings/lan.port');
  assert.equal(buildPath('/api/v1/blobs/{hash}', { hash: 'a/b c?#%' }), '/api/v1/blobs/a%2Fb%20c%3F%23%25');
  assert.equal(buildPath('/plugin-ui/{pluginId}/{version}/{path…}', { pluginId: 'com.x', version: '1.0.0', path: 'ui/a b.js' }), '/plugin-ui/com.x/1.0.0/ui/a%20b.js');
  assert.equal(buildPath('/{path…}', { path: '' }), '/');
  assert.throws(() => buildPath('/api/v1/blobs/{hash}', {}), /hash/);
  assert.throws(() => buildPath('/api/v1/blobs/{hash}', { hash: '' }), /hash/);
});

test('匹配路径：逐段解码；坏的百分号编码、空段、多出的段都不匹配', () => {
  assert.deepEqual(matchPath('/api/v1/blobs/{hash}', '/api/v1/blobs/a%20b'), { hash: 'a b' });
  assert.deepEqual(matchPath('/{path…}', '/'), { path: '' });
  assert.deepEqual(matchPath('/{path…}', '/assets/app.js'), { path: 'assets/app.js' });
  for (const pathname of ['/api/v1/blobs/%E0%A4%A', '/api/v1/blobs/', '/api/v1/blobs/a/b', '/api/v1/blob/a', 'api/v1/blobs/a']) {
    assert.equal(matchPath('/api/v1/blobs/{hash}', pathname), undefined, pathname);
  }
});

test('性质：随机参数拼出的路径再匹配回来得到同样的参数', () => {
  const chars = ['a', 'Z', '0', ' ', '/', '%', '?', '#', '.', '中', '😀', '-', '+'];
  const word = (r: Rng): string => Array.from({ length: 1 + r.int(6) }, () => r.pick(chars)).join('');
  const templates = ROUTES.map(urlPathOf).filter((template) => pathParamNames(template).length > 0);
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = rng(seed);
    const template = r.pick(templates);
    const params = Object.fromEntries(pathParamNames(template).map((name) => [name, word(r)]));
    assert.deepEqual(matchPath(template, buildPath(template, params)), params, `种子 ${seed}：${template}`);
  }
});

test('[E-14] 匹配路由：/api/v1 下按路由表；字面段多的优先（DELETE /devices/self 不当成某台设备）', () => {
  assert.deepEqual(found(matchRoute('GET', '/api/v1/whoami')), { name: 'whoami', params: {} });
  assert.deepEqual(found(matchRoute('DELETE', '/api/v1/devices/self')), { name: 'devices.unpairSelf', params: {} });
  assert.deepEqual(found(matchRoute('DELETE', '/api/v1/devices/dev_1')), { name: 'devices.revoke', params: { deviceId: 'dev_1' } });
  assert.deepEqual(found(matchRoute('PUT', '/api/v1/settings/lan.port')), { name: 'settings.set', params: { key: 'lan.port' } });
  assert.deepEqual(found(matchRoute('POST', '/api/v1/providers/detect-local')), { name: 'models.detectLocal', params: {} });
  assert.deepEqual(found(matchRoute('POST', '/api/v1/tasks/tsk_1/pause')), { name: 'task.pause', params: { rootTaskId: 'tsk_1' } });
});

test('[E-14] 方法不对给 405 和允许的方法（OPTIONS 也是 405）；没登记的路径是 not_found，交给 gateway 按凭据回 401 或 404', () => {
  assert.deepEqual(matchRoute('POST', '/api/v1/whoami'), { kind: 'method_not_allowed', allow: ['GET'] });
  assert.deepEqual(matchRoute('OPTIONS', '/api/v1/session'), { kind: 'method_not_allowed', allow: ['DELETE', 'POST'] });
  assert.deepEqual(matchRoute('GET', '/api/v1/approvals/apr_1/resolve'), { kind: 'method_not_allowed', allow: ['POST'] });
  for (const pathname of ['/api/v1/nope', '/api/v1', '/api/v2/whoami', '/api/whoami', '/api', '/api/v1/whoami/']) {
    assert.deepEqual(matchRoute('GET', pathname), { kind: 'not_found' }, pathname);
  }
});

test('静态页面与面板文件：/api/ 以外的路径；HEAD 当 GET；面板文件优先于静态页面', () => {
  assert.deepEqual(found(matchRoute('GET', '/')), { name: 'static.get', params: { path: '' } });
  assert.deepEqual(found(matchRoute('HEAD', '/assets/app-1.js')), { name: 'static.get', params: { path: 'assets/app-1.js' } });
  assert.deepEqual(found(matchRoute('GET', '/plugin-ui/com.example.crm/1.2.0/ui/index.html')), {
    name: 'plugin.panelFile', params: { pluginId: 'com.example.crm', version: '1.2.0', path: 'ui/index.html' },
  });
  assert.deepEqual(matchRoute('POST', '/tasks'), { kind: 'method_not_allowed', allow: ['GET', 'HEAD'] });
  assert.deepEqual(matchRoute('HEAD', '/api/v1/whoami'), { kind: 'method_not_allowed', allow: ['GET'] });
});
