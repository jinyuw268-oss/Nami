export function expectFindings(list: readonly unknown[]): void {
  if (list.length !== 0) throw new Error('有问题');
}
