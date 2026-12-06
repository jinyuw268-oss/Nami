// 2-22: Picture conversion machine in scene product-helper It's...img.convert (06b I'm sorry 4.9 Section).
// Same as the product.imageConverterFromHelper- The sandbox is still empty, only by this sub-order.out/helper/- No, I'm not.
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
