// 安全说明页（07 第 11.1 节，10 第 9.3 节）：每条一个块，按顺序排成 1 至 12；默认折叠，只显示标题和“意味着什么”的第一句
// 点开看四栏全文（意味着什么、本产品做了什么来缩小、界面怎么告诉你、你可以选的加固）。不显示内部编号，不加“滚到底才能点知道了”这类强制手段。
// 条目是系统写的字，不是模型写的：纯文本，只把反引号包起来的片段（文件名、命令）排成等宽字。
// 第一次打开时在主区上方出现一次（SafetyIntro），之后常驻设置页（设置页随后接）。
import { Fragment } from 'react';
import { SAFETY_ITEMS, SAFETY_INTRO_BASIS, SAFETY_INTRO_KEY, dismissSafetyIntro, type SafetyItem } from '../safety/items.js';
import { shouldShow } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { TEST_IDS } from '../text/testIds.js';
import { TEXTS } from '../text/texts.js';

/** 第一句：到第一个句号（含）。没有句号就是整段。 */
export function firstSentence(text: string): string {
  const end = text.indexOf('。');
  return end < 0 ? text : text.slice(0, end + 1);
}

/** 反引号包起来的片段排成等宽字，其余原样。 */
export function Plain({ text }: { readonly text: string }) {
  return <>{text.split('`').map((part, index) => (index % 2 === 1 ? <code key={index}>{part}</code> : <Fragment key={index}>{part}</Fragment>))}</>;
}

export function SafetyPage({ items }: { readonly items: readonly SafetyItem[] }) {
  return (
    <section className="c-safety" data-test={TEST_IDS.safetyPage}>
      <h2 className="c-safety__title">{TEXTS.safetyTitle}</h2>
      <ol className="c-safety__list">
        {items.map((item) => (
          <li className="c-safety__item" key={item.id}>
            <details className="c-safety__details">
              <summary className="c-safety__summary">
                <span className="c-safety__id">{item.title}</span>
                <span className="c-safety__lead"><Plain text={firstSentence(item.means)} /></span>
              </summary>
              <dl className="c-safety__fields">
                <dt>{TEXTS.safetyMeans}</dt><dd><Plain text={item.means} /></dd>
                <dt>{TEXTS.safetyMitigation}</dt><dd><Plain text={item.mitigation} /></dd>
                <dt>{TEXTS.safetyShown}</dt><dd><Plain text={item.shown} /></dd>
                <dt>{TEXTS.safetyAdvice}</dt><dd><Plain text={item.advice} /></dd>
              </dl>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 第一次打开界面时出现一次；点“知道了”记下，刷新后不再出现。 */
export function SafetyIntro() {
  const store = useStore();
  const visible = useStoreSelector((snapshot) => shouldShow(snapshot.local, SAFETY_INTRO_KEY, SAFETY_INTRO_BASIS));
  if (!visible) return null;
  return (
    <div className="c-safety-intro" data-test={TEST_IDS.safetyIntro}>
      <p className="c-safety-intro__lead">{TEXTS.safetyIntroLead}</p>
      <SafetyPage items={SAFETY_ITEMS} />
      <button type="button" className="c-safety-intro__dismiss" data-test={TEST_IDS.safetyIntroDismiss} onClick={() => { dismissSafetyIntro(store); }}>{TEXTS.safetyDismiss}</button>
    </div>
  );
}
