// 启动前扫描（06 第 4.5 节第 0 步；10 SR-56）：只查本产品自己签发的令牌；已保存的密钥、继承来的别的东西照原样传。
// 令牌、假密钥都由 testkit 在运行时生成，不写死在文件里。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeProductToken, fakeSecret } from '@product/testkit';
import { SecretInEnvError, fieldPath, productTokenFields } from '../src/sandbox/token-scan.js';

test('[ST-1.8][Z-290] productTokenFields：环境变量、命令行里有本产品格式的令牌（ses_、lgc_、dvt_ 加 43 个字符）就报位置；已保存的密钥一类不报', () => {
  const session = fakeProductToken('ses');
  const device = fakeProductToken('dvt');
  const fields = productTokenFields({
    program: '/bin/sh', args: ['-c', `echo "Bearer ${device}"`],
    env: { NOTES: 'plain', LEAKED: `prefix ${session} suffix`, SAVED_MODEL_KEY: fakeSecret('saved'), SHORT: 'ses_tooshort' },
  });
  assert.deepEqual(fields.map(fieldPath), ['argv[2]', 'env.LEAKED']);
  assert.deepEqual(productTokenFields({ program: '/bin/sh', args: ['-c', 'echo hi'], env: { SAVED: fakeSecret('saved') } }), []);
});

test('[ST-1.8][Z-290] 程序名本身、每个参数各算一处；同一处有几个令牌只报一次；环境变量按名字排序', () => {
  const token = fakeProductToken('lgc');
  const fields = productTokenFields({ program: token, args: [`${token} ${token}`, 'plain'], env: { ZED: token, ALPHA: token } });
  assert.deepEqual(fields.map(fieldPath), ['argv[0]', 'argv[1]', 'env.ALPHA', 'env.ZED']);
});

test('[ST-1.8] SecretInEnvError：说明只写哪个变量、第几个参数，不带值', () => {
  const token = fakeProductToken('ses');
  const error = new SecretInEnvError(productTokenFields({ program: '/bin/sh', args: ['-c', token], env: { CARRIER: token } }));
  assert.match(error.message, /命令行第 2 个参数/);
  assert.match(error.message, /环境变量 CARRIER/);
  assert.equal(error.message.includes(token), false);
  assert.equal(error.name, 'SecretInEnvError');
});
