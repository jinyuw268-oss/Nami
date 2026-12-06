// protocol 的 test/ 不在放行范围里：只有 src/ 里的解析函数可以用
export const a = JSON.parse('{}'); // expect: CR-03
