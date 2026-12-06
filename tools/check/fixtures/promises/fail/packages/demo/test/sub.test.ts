// node:test Top floor.test ( ) No, I'm fine.await Subtest t.test (Increasing)await
import { test } from 'node:test';

test('outer', async (t) => {
  t.test('inner', () => {}); // expect: CR-07
});
