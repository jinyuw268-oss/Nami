// 防字符欺骗（10 第 5.4 节第 1 条，SR-61）：不可见字符和双向控制字符显示成可见的转义（如 ⟨U+202E⟩），
// 它们能让命令或文件名看上去和实际不同。审批卡片的事实栏和外来文字、Agent 的理由栏都经过它。换行和制表保留。
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export function escapeInvisible(text: string): string {
  return text.replace(INVISIBLE, (char) => {
    if (char === '\n' || char === '\t') return char;
    const code = char.codePointAt(0) ?? 0;
    return `⟨U+${code.toString(16).toUpperCase().padStart(4, '0')}⟩`;
  });
}
