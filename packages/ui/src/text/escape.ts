// Protection against character fraud (10 Section 5.4, Article 1, SR-61: Invisible characters and two-way control characters display visible transliteration (e. g. ⟨)U+202E⟩),
// They make the order or file name look different...the fact fields and external text for the card, and they make it look different.Agent The reason column goes through it. Lines and tabs are kept.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export function escapeInvisible(text: string): string {
  return text.replace(INVISIBLE, (char) => {
    if (char === '\n' || char === '\t') return char;
    const code = char.codePointAt(0) ?? 0;
    return `⟨U+${code.toString(16).toUpperCase().padStart(4, '0')}⟩`;
  });
}
