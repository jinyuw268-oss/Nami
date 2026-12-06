// fakeProductToken()：验收和安全探针要“本产品格式的假令牌”（ST-1.8：ses_ 加 43 个字符）时用它生成，不把令牌写死在文件里
// （写死会被 check:secrets 当成真令牌）。前缀和长度照 08 第 3.1 节与 secret-patterns.json；随机部分来自固定种子，
// 同一个测试文件每次运行得到同一串，同一进程里依次不同。令牌只在内存里用，别打印进日志。
import { SeededRandom } from '../core/seeded.js';

export type ProductTokenKind = 'ses' | 'lgc' | 'dvt';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const TAIL_LENGTH = 43;
const random = new SeededRandom(0x70c3);

export function fakeProductToken(kind: ProductTokenKind = 'ses'): string {
  let tail = '';
  for (let i = 0; i < TAIL_LENGTH; i += 1) tail += ALPHABET.charAt(Math.floor(random.next() * ALPHABET.length));
  return `${kind}_${tail}`;
}
