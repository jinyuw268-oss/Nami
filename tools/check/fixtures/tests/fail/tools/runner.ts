// tools/ 下不是测试的文件也查 --test-only 与主目录、绝对路径。
export const args = ['--test', '--test-only']; // expect: CR-16
export const home = '~'; // expect: CR-15
