// void 后面是 Promise 却没写原因。这里不能用行尾的预期标记（行尾注释本身就算写了原因），应报的行在样例根目录的 expect.json 里
declare function load(): Promise<number>;
declare function maybe(): Promise<void> | undefined;
declare const flag: boolean;

export async function a(): Promise<void> {
  void load();
  void load().then(() => 1);
  flag && void load();
  void maybe();
  void load(); //
  const other = 1; // 这是上一条语句自己的注释，和下一行无关
  void load();
  // 隔了一行空行的注释不算

  void load();
  await load();
  void other;
}
