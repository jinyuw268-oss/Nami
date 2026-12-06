// Security Note Page (07 Section 11.1, 10 Section 9.3): one block per article, in order of 1 to 12; default fold, only the title and the first sentence "What does it mean"
// Click on the full four columns (means what the product does to shrink, the interface tells you how to strengthen it, you can choose). No internal numbers, no "rolling" to find out about these kinds of coercive devices.
// The entry is written by the system, not by a model: it is a plain text, and only the fractions (file name, command) wrapped in an inverted quotation are given in the same width.
// One time, when the first opening was over the main area.SafetyIntro), then stay on the settings page (set pages to follow).
import { Fragment } from 'react';
import { SAFETY_ITEMS, SAFETY_INTRO_BASIS, SAFETY_INTRO_KEY, dismissSafetyIntro, type SafetyItem } from '../safety/items.js';
import { shouldShow } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { TEST_IDS } from '../text/testIds.js';
import { TEXTS } from '../text/texts.js';

/** First sentence: to the first period (inclusive). No period is the whole paragraph.*/
export function firstSentence(text: string): string {
  const end = text.indexOf('。');
  return end < 0 ? text : text.slice(0, end + 1);
}

/** The inverted sections are in equal width, the rest as they are.*/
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

/** The first time I opened the interface, it was written down, and it was refreshed and never came back.*/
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
