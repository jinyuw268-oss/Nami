// Pre-start scan (06 Section 4.5 0 step; 10 SR-56: Only the tokens issued by the product; the key that has been saved, the other things that have been inherited, are transmitted as they are.
// All the tokens, all the fake keys.testkit Generates on run, not in files.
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
