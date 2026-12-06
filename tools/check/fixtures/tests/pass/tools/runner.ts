// 不是测试文件：正则字面量里的写法不算字符串，RegExp 的 test 方法也不是测试。
const onlyFlag = /--test-only/;
export const isTestFile = (file: string): boolean => /\.test\.ts$/.test(file) && !onlyFlag.test(file);
