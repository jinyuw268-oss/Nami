// 审批判定的纯函数目录：相对路径引出目录、用随机数都报。
import { engine } from '../engine.js'; // expect: CR-09
export function decide(): number {
  return Math.random() + engine; // expect: E-11
}
