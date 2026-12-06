import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConnectTarget, parseForwardTarget } from '../src/proxy/target.js';

// The filter agent only accepts two requests: CONNECT It's...host:port, and the express form of the absolute address HTTP (06 Section 4.3 )
// The host of the trial is given to the host of the 05, and the host of the actual host is given here: the only way to write is to write it in lowercase.punycode, IP"The law" is a vague, unsettled refusal.

const connect = (text: string): unknown => parseConnectTarget(text);
const forward = (text: string): unknown => parseForwardTarget(text);
const refused = (reason: string): unknown => ({ ok: false, reason });

test('[06-4.3] parseConnectTarget：host:port，主机转小写、去掉末尾的点、带方括号的 IPv6 去掉方括号', () => {
  assert.deepEqual(connect('example.com:443'), { ok: true, target: { host: 'example.com', port: 443 } });
  assert.deepEqual(connect('Example.COM:8443'), { ok: true, target: { host: 'example.com', port: 8443 } });
  assert.deepEqual(connect('example.com.:443'), { ok: true, target: { host: 'example.com', port: 443 } });
  assert.deepEqual(connect('xn--bcher-kva.example:443'), { ok: true, target: { host: 'xn--bcher-kva.example', port: 443 } });
  assert.deepEqual(connect('my_service:80'), { ok: true, target: { host: 'my_service', port: 80 } });
  assert.deepEqual(connect('[::1]:8080'), { ok: true, target: { host: '::1', port: 8080 } });
  assert.deepEqual(connect('[2001:DB8::1]:443'), { ok: true, target: { host: '2001:db8::1', port: 443 } });
});

test('[SR-18] parseConnectTarget：IP 写成别的样子（十进制整数、十六进制、省略段、映射、0.0.0.0）一律还原成规范地址再交出去判', () => {
  assert.deepEqual(connect('2130706433:80'), { ok: true, target: { host: '127.0.0.1', port: 80 } });
  assert.deepEqual(connect('0x7f.1:80'), { ok: true, target: { host: '127.0.0.1', port: 80 } });
  assert.deepEqual(connect('127.1:80'), { ok: true, target: { host: '127.0.0.1', port: 80 } });
  assert.deepEqual(connect('[::ffff:127.0.0.1]:80'), { ok: true, target: { host: '127.0.0.1', port: 80 } });
  assert.deepEqual(connect('[::FFFF:7f00:1]:80'), { ok: true, target: { host: '127.0.0.1', port: 80 } });
  assert.deepEqual(connect('0.0.0.0:80'), { ok: true, target: { host: '127.0.0.1', port: 80 } });
  assert.deepEqual(connect('[::]:80'), { ok: true, target: { host: '::1', port: 80 } });
  assert.deepEqual(connect('8.8.8.8:53'), { ok: true, target: { host: '8.8.8.8', port: 53 } });
});

test('[06-4.3] parseConnectTarget：端口必须写、必须是 1 到 65535 的十进制整数', () => {
  for (const bad of ['example.com', 'example.com:', 'example.com:0', 'example.com:65536', 'example.com:99999999', 'example.com:44a', 'example.com:-1',
    '[::1]']) {
    assert.deepEqual(connect(bad), refused('port'), bad);
  }
  assert.deepEqual(connect('example.com:65535'), { ok: true, target: { host: 'example.com', port: 65535 } });
  assert.deepEqual(connect('example.com:1'), { ok: true, target: { host: 'example.com', port: 1 } });
});

test('[06-4.3] parseConnectTarget：主机部分含糊的拒绝（空、带用户信息、路径、空白和控制字符、没加方括号的 IPv6、非 ASCII、不合格的 IPv6）', () => {
  for (const bad of ['', ':443', 'user@example.com:443', 'example.com:443/path', 'example.com:443?x=1', 'a b.com:443', 'example.com:4 3',
    'example.com:443\r\nX: y', '::1:80', 'bücher.example:443', '[::127.0.0.1]:80', '[fe80::1%25en0]:80', '[::1:80', 'a..b:443', '.a.com:443',
    'exa<mple.com:443', 'example.com\\@evil.com:443', `${'a'.repeat(64)}.com:443`, `${'a.'.repeat(130)}com:443`, '1.2.3.4.5:80', 'example.123:80']) {
    assert.deepEqual(connect(bad), refused('host'), JSON.stringify(bad));
  }
});

test('[06-4.3] parseForwardTarget：绝对地址形式的 http，端口缺省 80，路径与查询原样保留，Host 头按目标重写', () => {
  assert.deepEqual(forward('http://example.com/a/b?x=1'), {
    ok: true, target: { host: 'example.com', port: 80, path: '/a/b?x=1', hostHeader: 'example.com' },
  });
  assert.deepEqual(forward('HTTP://Example.com:8080/'), { ok: true, target: { host: 'example.com', port: 8080, path: '/', hostHeader: 'example.com:8080' } });
  assert.deepEqual(forward('http://example.com'), { ok: true, target: { host: 'example.com', port: 80, path: '/', hostHeader: 'example.com' } });
  assert.deepEqual(forward('http://example.com?x=1'), { ok: true, target: { host: 'example.com', port: 80, path: '/?x=1', hostHeader: 'example.com' } });
  assert.deepEqual(forward('http://[::1]:3000/x'), { ok: true, target: { host: '::1', port: 3000, path: '/x', hostHeader: '[::1]:3000' } });
  assert.deepEqual(forward('http://[::1]/'), { ok: true, target: { host: '::1', port: 80, path: '/', hostHeader: '[::1]' } });
  assert.deepEqual(forward('http://0.0.0.0:80/'), { ok: true, target: { host: '127.0.0.1', port: 80, path: '/', hostHeader: '127.0.0.1' } });
});

test('[06-4.3] parseForwardTarget：路径不被规范化（.. 与百分号编码原样转给对方，签名类接口要靠它），片段丢掉', () => {
  const result = forward('http://example.com/a/../b/%2e%2e/c%2Fd?q=%41&r=1#frag');
  assert.deepEqual(result, { ok: true, target: { host: 'example.com', port: 80, path: '/a/../b/%2e%2e/c%2Fd?q=%41&r=1', hostHeader: 'example.com' } });
});

test('[06-4.3] parseForwardTarget：只收绝对地址的 http；origin 形式、https、别的协议、星号都拒绝', () => {
  assert.deepEqual(forward('/path'), refused('form'));
  assert.deepEqual(forward('*'), refused('form'));
  assert.deepEqual(forward('example.com:80'), refused('form'));
  assert.deepEqual(forward('https://example.com/'), refused('scheme'));
  assert.deepEqual(forward('ftp://example.com/'), refused('scheme'));
  assert.deepEqual(forward('ws://example.com/'), refused('scheme'));
});

test('[06-4.3] parseForwardTarget：路径里的空白和控制字符拒绝（防止往转出去的请求行里塞东西）', () => {
  assert.deepEqual(forward('http://example.com/a b'), refused('form'));
  assert.deepEqual(forward('http://example.com/a\r\nX: y'), refused('form'));
  assert.deepEqual(forward('http://example.com/a\u0000b'), refused('form'));
});

test('[06-4.3] parseForwardTarget：主机和端口含糊的拒绝（空主机、用户信息、反斜杠、空白、端口越界）', () => {
  assert.deepEqual(forward('http:///x'), refused('host'));
  assert.deepEqual(forward('http://user:pw@example.com/'), refused('host'));
  assert.deepEqual(forward('http://example.com\\@evil.com/'), refused('host'));
  assert.deepEqual(forward('http://exa mple.com/'), refused('host'));
  assert.deepEqual(forward('http://example.com:0/'), refused('port'));
  assert.deepEqual(forward('http://example.com:65536/'), refused('port'));
  assert.deepEqual(forward('http://example.com:80a/'), refused('port'));
  assert.deepEqual(forward('http://[::127.0.0.1]/'), refused('host'));
});
