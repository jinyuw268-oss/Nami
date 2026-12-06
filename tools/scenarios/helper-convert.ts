// 2-22：场景里的图片转换走本机 product-helper 的 img.convert（06b 第 4.9 节）。
// 和产品一样经 imageConverterFromHelper；沙箱启动仍是空的，只借这一次子命令。产物在 out/helper/，不进提交。
import { sandboxSlotImpl } from '@product/exec';
import { imageConverterFromHelper, type ImageConverter } from '@product/models';
import { ensureRealHelper } from '@product/testkit';

export function helperImageConverter(stagingDir: string): ImageConverter {
  const slot = sandboxSlotImpl(
    {
      probe: () => Promise.reject(new Error('场景不探测沙箱')),
      launch: () => Promise.reject(new Error('场景不启动沙箱')),
    },
    { helperPath: ensureRealHelper() },
  );
  return imageConverterFromHelper(slot, { stagingDir });
}
