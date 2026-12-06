// void And behind that is...Promise It's not possible to use the expected end-of-line mark.expect.json Lee.
declare function load(): Promise<number>;
declare function maybe(): Promise<void> | undefined;
declare const flag: boolean;

export async function a(): Promise<void> {
  void load();
  void load().then(() => 1);
  flag && void load();
  void maybe();
  void load(); //
  const other = 1; // This is the last statement of your own, not the next line.
  void load();
  // The notes from the empty line don't count.

  void load();
  await load();
  void other;
}
