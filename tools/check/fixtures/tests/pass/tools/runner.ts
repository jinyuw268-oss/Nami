// Not a test file: writing in a regular text is not a string.RegExp It's...test The method is not a test.
const onlyFlag = /--test-only/;
export const isTestFile = (file: string): boolean => /\.test\.ts$/.test(file) && !onlyFlag.test(file);
