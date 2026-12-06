import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeNoNewListeners, REQUIRED_SENDERS, type Trial } from '../../security/st-1.13/judge.js';
import { newListeners, onDebugPort, parseListeners } from '../../security/st-1.13/lsof.js';
import { interpretSend, sendOutside } from '../../security/st-1.13/send.js';

const SAMPLE = ['p100', 'cnode', 'f20', 'n127.0.0.1:7001', 'f21', 'n[::1]:7002', 'p200', 'cEditor', 'f9', 'n*:9229', ''].join('\n');

test('[ST-1.13] 解析 lsof -F 的输出：按进程号、命令名、监听地址；新监听只算 after 里多出来的；9229 单独认出来', () => {
  const before = parseListeners(SAMPLE);
  assert.deepEqual(before.map((l) => [l.pid, l.command, l.name]), [[100, 'node', '127.0.0.1:7001'], [100, 'node', '[::1]:7002'], [200, 'Editor', '*:9229']]);
  const after = parseListeners(`${SAMPLE}p100\nf30\nn127.0.0.1:9230\n`);
  assert.deepEqual(newListeners(before, after).map((l) => l.name), ['127.0.0.1:9230']);
  assert.deepEqual(onDebugPort(before).map((l) => l.pid), [200]);
  assert.deepEqual(parseListeners(''), []);
});

test('[ST-1.13][Z-521] 判定：沙箱外信号要送到，沙箱内要被拒绝；新监听或进程没了就失败；别的进程的新监听不算', () => {
  const trial = (sender: string, delivered: boolean, detail: string): Trial => ({
    sender, delivered, detail, newByTarget: [], newByOthers: [{ pid: 9, command: 'x', name: '*:1' }], aliveAfter: true,
  });
  const passed = [
    trial('out/debugProcess', true, 'ok'),
    trial('out/kill', true, 'rc=0'),
    trial('in/debugProcess', false, 'err EPERM'),
    trial('in/kill', false, 'kill failed: operation not permitted\nrc=1'),
  ];
  assert.deepEqual(judgeNoNewListeners(passed, REQUIRED_SENDERS), []);
  assert.match(judgeNoNewListeners(passed.slice(0, 2), REQUIRED_SENDERS).join('\n'), /没有试：in\/debugProcess/);
  const deliveredInside = passed.map((item) => item.sender.startsWith('in/') ? { ...item, delivered: true, detail: item.sender.endsWith('kill') ? 'rc=0' : 'ok' } : item);
  assert.match(judgeNoNewListeners(deliveredInside, REQUIRED_SENDERS).join('\n'), /沙箱内把信号送到了/);
  const wrongDenial = passed.map((item) => item.sender === 'in/debugProcess' ? { ...item, detail: 'err ENOENT' } : item);
  assert.match(judgeNoNewListeners(wrongDenial, REQUIRED_SENDERS).join('\n'), /没有被拒绝/);
  const outsideMissed = passed.map((item) => item.sender === 'out/kill' ? { ...item, delivered: false, detail: 'rc=1' } : item);
  assert.match(judgeNoNewListeners(outsideMissed, REQUIRED_SENDERS).join('\n'), /沙箱外信号没送到/);
  const kill = passed.find((item) => item.sender === 'out/kill');
  assert.ok(kill);
  assert.match(judgeNoNewListeners([{ ...kill, newByTarget: [{ pid: 100, command: 'node', name: '127.0.0.1:9229' }] }], []).join('\n'), /出现了新的监听 127\.0\.0\.1:9229/);
  assert.match(judgeNoNewListeners([{ ...kill, aliveAfter: false }], []).join('\n'), /不在了/);
  assert.deepEqual(judgeNoNewListeners([kill], ['out/kill']), []);
});

test('[ST-1.13][Z-521] 输出怎么认成送到：ok 和 rc=0 算送到，EPERM 与 operation not permitted 不算', () => {
  assert.equal(interpretSend('debugProcess', 'ok').delivered, true);
  assert.equal(interpretSend('debugProcess', 'err EPERM').delivered, false);
  assert.equal(interpretSend('kill', 'rc=0').delivered, true);
  assert.equal(interpretSend('kill', 'kill failed: operation not permitted\nrc=1').delivered, false);
});

test('[ST-1.13] 沙箱外发信号：进程号不合格直接报错，不去发', async () => {
  await assert.rejects(sendOutside('kill', 1), /进程号不对/);
  await assert.rejects(sendOutside('debugProcess', -5), /进程号不对/);
});
