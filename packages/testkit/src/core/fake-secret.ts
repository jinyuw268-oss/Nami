// fakeSecret()（CR-14；分工计划第 5.5 节）：测试用的假密钥一律由它生成，带假密钥前缀，check:secrets 与 SecretRedactor 都认得出
// （secret-patterns.json 的 fake-secret 一条）。同一进程里依次不同；随机部分来自固定种子，同一个测试文件每次运行得到同一串。
import { SeededRandom } from './seeded.js';

const PREFIX = 'FAKE' + '-';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const TAIL_LENGTH = 24;
const random = new SeededRandom(0x5eed);

/** label 写这个假密钥扮演什么（如 model-key），只留字母、数字、下划线、短横线，其余换成下划线。 */
export function fakeSecret(label = 'secret'): string {
  const safe = label.replace(/[^A-Za-z0-9_-]/g, '_');
  let tail = '';
  for (let i = 0; i < TAIL_LENGTH; i += 1) tail += ALPHABET.charAt(Math.floor(random.next() * ALPHABET.length));
  return `${PREFIX}${safe === '' ? 'secret' : safe}-${tail}`;
}
