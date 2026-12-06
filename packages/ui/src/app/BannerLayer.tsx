// 横幅层（07 第 4 节）：有才出现；同时出现时叠放、不互相遮盖，超过 3 条折叠成“还有 N 条”。
import type { Banner } from '../store/select/banners.js';
import { collapseBanners } from '../store/select/banners.js';
import { useStore } from '../store/react.js';
import { TEXTS } from '../text/texts.js';
import { TEST_IDS } from '../text/testIds.js';

export function BannerLayer({ banners }: { readonly banners: readonly Banner[] }) {
  const store = useStore();
  if (banners.length === 0) return null;
  const { shown, hidden } = collapseBanners(banners);
  return (
    <section className="c-banners" aria-label="提示" data-test={TEST_IDS.bannerLayer}>
      {shown.map((banner) => (
        <p key={banner.id} className={`c-banners__item c-banners__item--${banner.tone}`} data-test={TEST_IDS.banner} data-banner-id={banner.id} role="status">
          {banner.text}
          {banner.detail === undefined ? null : <small className="c-banners__detail">{banner.detail}</small>}
          {banner.action === undefined ? null : (
            <button type="button" className="c-banners__action" data-test={TEST_IDS.bannerReconnect} onClick={() => { store.reconnect(); }}>{banner.action.label}</button>
          )}
        </p>
      ))}
      {hidden > 0 ? <p className="c-banners__more">{TEXTS.moreBanners(hidden)}</p> : null}
    </section>
  );
}
