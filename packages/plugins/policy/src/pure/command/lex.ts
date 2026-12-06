// Original command posix Thesaurus (05 Section 3.5 1 Step): Cut a command into a conduit, command, word and redirection, and refer it to the classification.
// Cuts undecided: no variable spread, matching ~, only the words marked are uncertain; really cannot be opened to return the reason for failure, grouping cmd_opaque.
// if, for, while, until, case, {...;}, the sections defined by the function are cut apart and are grouped like subhulls.
// here-document The text is reoriented.target Lee, not the target. Give the order to the group.

export interface Word {
  readonly text: string;                       // Delete the quote and transliteration; variable, replacement, and keep the same text as it is.
  readonly exact: boolean;                     // No variables, command replacement, matching and brackets without quotation marks: text The parameters that the program has.
  readonly tilde: boolean;                     // Start with ~ without quotation marks, by grouping machine.home Expand
  readonly assignment: boolean;                // NAME=... variable value-based writing (name and equivalent not quoted)
  readonly substitutions: readonly Script[];   // $[], inverted, <(), > () command
}
// heredoc It's...target: text is the text; when the descriptor is quoted exact For real, the text is not expanded, or $() in the text, inverted substitutions
export type RedirectMode = 'write' | 'append' | 'read' | 'read_write' | 'duplicate' | 'string' | 'heredoc';
export interface Redirect { readonly mode: RedirectMode; readonly fd?: number; readonly target: Word }
// words: for. the value taken from, case The object and mode of the communication, the words in the [[ ]]; bodies: paragraphs, in the original language; defined in function words Function name
export type CompoundKeyword = 'if' | 'for' | 'while' | 'until' | 'case' | 'brace' | 'cond' | 'arith' | 'function';
export type Command =
  | { readonly kind: 'simple'; readonly words: readonly Word[]; readonly redirects: readonly Redirect[] }
  | { readonly kind: 'subshell'; readonly body: Script; readonly redirects: readonly Redirect[] }
  | { readonly kind: 'compound'; readonly keyword: CompoundKeyword; readonly words: readonly Word[]; readonly bodies: readonly Script[]; readonly redirects: readonly Redirect[] };
export interface Pipeline { readonly commands: readonly Command[] }   // Commands linked with a twilight or a twilight
export interface Script { readonly pipelines: readonly Pipeline[] }  // Press; & || line break-up, in the original language
export type LexFailure =
  | 'unterminated_quote' | 'unterminated_substitution' | 'unbalanced_paren' | 'dangling_operator'
  | 'missing_redirect_target' | 'unterminated_compound' | 'unexpected_keyword';
export type LexResult = { readonly ok: true; readonly script: Script } | { readonly ok: false; readonly reason: LexFailure };

const STARTS: ReadonlySet<string> = new Set(['if', 'for', 'select', 'while', 'until', 'case', 'function', '{', '[[']);
const CLOSERS: ReadonlySet<string> = new Set(['then', 'else', 'elif', 'fi', 'do', 'done', 'esac', '}', ']]']);
const THEN: ReadonlySet<string> = new Set(['then']);
const IF_REST: ReadonlySet<string> = new Set(['elif', 'else', 'fi']);
const FI: ReadonlySet<string> = new Set(['fi']);
const DO: ReadonlySet<string> = new Set(['do']);
const DONE: ReadonlySet<string> = new Set(['done']);
const ESAC: ReadonlySet<string> = new Set(['esac']);
const IN: ReadonlySet<string> = new Set(['in']);
const BRACE: ReadonlySet<string> = new Set(['}']);
const NOTHING: ReadonlySet<string> = new Set();
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BLANK = new Set([' ', '\t']);
const ENDS_WORD = new Set([' ', '\t', '\n', ';', '&', '|', '(', ')', '<', '>']);
const COND_OPERATORS = new Set(['&', '|', '<', '>', '(', ')', '!', '\n']);
const EMPTY: Word = { text: '', exact: true, tilde: false, assignment: false, substitutions: [] };

class Stop extends Error {
  readonly reason: LexFailure;
  constructor(reason: LexFailure) { super(reason); this.reason = reason; }
}

interface RawWord { word: Word; plain: boolean }
interface PendingHeredoc { redirect: { mode: RedirectMode; fd?: number; target: Word }; delimiter: string; quoted: boolean; strip: boolean }

class Lexer {
  private at = 0;
  private readonly text: string;
  private readonly closer: ')' | '';
  private pending: PendingHeredoc[] = [];
  constructor(text: string, closer: ')' | '') { this.text = text; this.closer = closer; }

  private peek(offset = 0): string { return this.text.charAt(this.at + offset); }
  private startsWith(s: string): boolean { return this.text.startsWith(s, this.at); }
  private atEnd(): boolean { return this.at >= this.text.length; }

  private skipBlanks(newlines: boolean): void {
    for (;;) {
      const c = this.peek();
      if (BLANK.has(c)) this.at += 1;
      else if (newlines && c === '\n') this.newline();
      else if (c === '\\' && this.peek(1) === '\n') this.at += 2;
      else if (c === '#') while (!this.atEnd() && this.peek() !== '\n') this.at += 1;
      else return;
    }
  }

  private newline(): void {
    this.at += 1;
    this.readHeredocs();
  }

  // Read the last one after the change.here-document Text until the break in a single row; no break in the line read to the end (bash I'll take it.
  readHeredocs(): void {
    for (const heredoc of this.pending.splice(0)) {
      const lines: string[] = [];
      while (!this.atEnd()) {
        const found = this.text.indexOf('\n', this.at);
        const end = found < 0 ? this.text.length : found;
        const raw = this.text.slice(this.at, end);
        this.at = found < 0 ? end : end + 1;
        const line = heredoc.strip ? raw.replace(/^\t+/, '') : raw;
        if (line === heredoc.delimiter) break;
        lines.push(line);
      }
      const body = lines.join('\n');
      heredoc.redirect.target = { text: body, exact: heredoc.quoted, tilde: false, assignment: false, substitutions: heredoc.quoted ? [] : expansions(body) };
    }
  }

  private closes(): boolean { return this.atEnd() || (this.closer !== '' && this.peek() === this.closer); }

  // Is this your current location?stops The word in the file (without quotation marks, at the beginning of the order), does not move forward
  private atKeyword(stops: ReadonlySet<string>): boolean {
    if (stops.size === 0 || this.closes() || ENDS_WORD.has(this.peek())) return false;
    const start = this.at;
    const raw = this.word();
    this.at = start;
    return raw.plain && stops.has(raw.word.text);
  }

  private expect(keywords: ReadonlySet<string>): string {
    this.skipBlanks(true);
    if (this.closes()) throw new Stop('unterminated_compound');
    const raw = this.word();
    if (!raw.plain || !keywords.has(raw.word.text)) throw new Stop('unexpected_keyword');
    return raw.word.text;
  }

  list(stops: ReadonlySet<string>, inCase = false): Script {
    const pipelines: Pipeline[] = [];
    const ends = (): boolean => this.closes() || this.atKeyword(stops) || (inCase && (this.startsWith(';;') || this.startsWith(';&')));
    for (;;) {
      this.skipBlanks(true);
      if (ends()) return { pipelines };
      if (this.peek() === ')') throw new Stop('unbalanced_paren');
      pipelines.push(this.pipeline());
      this.skipBlanks(false);
      if (this.startsWith('&&') || this.startsWith('||')) {
        this.at += 2;
        this.skipBlanks(true);
        if (ends()) throw new Stop('dangling_operator');
      } else if (inCase && (this.startsWith(';;') || this.startsWith(';&'))) {
        return { pipelines };
      } else if (this.peek() === ';' || this.peek() === '&') {
        this.at += 1;
      } else if (this.peek() === '\n') {
        this.newline();
      } else if (!ends()) {
        throw new Stop(this.peek() === ')' ? 'unbalanced_paren' : 'dangling_operator');
      }
    }
  }

  private pipeline(): Pipeline {
    const commands: Command[] = [this.command()];
    for (;;) {
      this.skipBlanks(false);
      if (this.startsWith('||') || this.peek() !== '|') return { commands };
      this.at += this.startsWith('|&') ? 2 : 1;
      this.skipBlanks(true);
      commands.push(this.command());
    }
  }

  private command(): Command {
    this.skipBlanks(false);
    if (this.startsWith('!') && BLANK.has(this.peek(1))) { this.at += 1; this.skipBlanks(false); }
    if (this.startsWith('((')) {
      this.at += 2;
      this.skipBalanced('(', ')');
      this.skipBalanced('(', ')');
      return this.compound('arith', [], []);
    }
    if (this.peek() === '(') {
      this.at += 1;
      const body = this.inner('unbalanced_paren');
      return { kind: 'subshell', body, redirects: this.redirectsOnly() };
    }
    const start = this.at;
    if (!this.closes() && !ENDS_WORD.has(this.peek())) {
      const first = this.word();
      const name = first.word.text;
      if (first.plain && STARTS.has(name)) return this.keywordCommand(name);
      if (first.plain && CLOSERS.has(name)) throw new Stop('unexpected_keyword');
      this.skipBlanks(false);
      if (first.plain && NAME.test(name) && this.startsWith('()')) { this.at += 2; return this.functionBody(first.word); }
      this.at = start;
    }
    const words: Word[] = [];
    const redirects: Redirect[] = [];
    for (;;) {
      this.skipBlanks(false);
      const redirect = this.redirect();
      if (redirect !== undefined) { redirects.push(redirect); continue; }
      const c = this.peek();
      const processSubstitution = (c === '<' || c === '>') && this.peek(1) === '(';
      if (this.closes() || (ENDS_WORD.has(c) && !processSubstitution)) {
        if (c === '(') throw new Stop('unbalanced_paren');
        if (words.length === 0 && redirects.length === 0) throw new Stop('dangling_operator');
        return { kind: 'simple', words, redirects };
      }
      words.push(this.word().word);
    }
  }

  private compound(keyword: CompoundKeyword, words: Word[], bodies: Script[]): Command {
    return { kind: 'compound', keyword, words, bodies, redirects: this.redirectsOnly() };
  }

  private functionBody(name: Word): Command {
    this.skipBlanks(true);
    return this.compound('function', [name], [{ pipelines: [{ commands: [this.command()] }] }]);
  }

  private keywordCommand(name: string): Command {
    const words: Word[] = [];
    const bodies: Script[] = [];
    switch (name) {
      case 'if': {
        let next = 'elif';
        while (next === 'elif') {
          bodies.push(this.list(THEN));
          this.expect(THEN);
          bodies.push(this.list(IF_REST));
          next = this.expect(IF_REST);
        }
        if (next === 'else') { bodies.push(this.list(FI)); this.expect(FI); }
        return this.compound('if', words, bodies);
      }
      case 'while':
      case 'until':
        bodies.push(this.list(DO));
        this.expect(DO);
        bodies.push(this.list(DONE));
        this.expect(DONE);
        return this.compound(name, words, bodies);
      case 'for':
      case 'select':
        this.forHeader(words);
        this.expect(DO);
        bodies.push(this.list(DONE));
        this.expect(DONE);
        return this.compound('for', words, bodies);
      case 'case':
        this.skipBlanks(false);
        words.push(this.word().word);
        this.expect(IN);
        this.caseItems(words, bodies);
        return this.compound('case', words, bodies);
      case '{':
        bodies.push(this.list(BRACE));
        this.expect(BRACE);
        return this.compound('brace', words, bodies);
      case '[[':
        this.condWords(words);
        return this.compound('cond', words, bodies);
      default: {
        this.skipBlanks(false);
        const fn = this.word().word;
        this.skipBlanks(false);
        if (this.startsWith('()')) this.at += 2;
        return this.functionBody(fn);
      }
    }
  }

  // for Name [s]in Words... or for ((... ) Here.do Previous Separator
  private forHeader(words: Word[]): void {
    this.skipBlanks(false);
    if (this.startsWith('((')) {
      this.at += 2;
      this.skipBalanced('(', ')');
      this.skipBalanced('(', ')');
    } else {
      this.word();
      this.skipBlanks(true);
      if (this.atKeyword(IN)) {
        this.word();
        for (this.skipBlanks(false); !this.closes() && !ENDS_WORD.has(this.peek()); this.skipBlanks(false)) words.push(this.word().word);
      }
    }
    for (this.skipBlanks(true); this.peek() === ';'; this.skipBlanks(true)) this.at += 1;
  }

  private caseItems(words: Word[], bodies: Script[]): void {
    for (;;) {
      this.skipBlanks(true);
      if (this.atKeyword(ESAC)) { this.expect(ESAC); return; }
      if (this.closes()) throw new Stop('unterminated_compound');
      if (this.peek() === '(') this.at += 1;
      for (;;) {
        this.skipBlanks(false);
        if (this.peek() === ')') { this.at += 1; break; }
        if (this.peek() === '|') { this.at += 1; continue; }
        if (this.closes()) throw new Stop('unterminated_compound');
        if (ENDS_WORD.has(this.peek())) throw new Stop('unexpected_keyword');
        words.push(this.word().word);
      }
      bodies.push(this.list(ESAC, true));
      if (this.startsWith(';;&')) this.at += 3;
      else if (this.startsWith(';;') || this.startsWith(';&')) this.at += 2;
    }
  }

  // Word in [(...]]: & || < ( ) > )! Here is the condition operator, not separator or redirection
  private condWords(words: Word[]): void {
    for (;;) {
      this.skipBlanks(false);
      if (this.startsWith(']]')) { this.at += 2; return; }
      if (this.atEnd()) throw new Stop('unterminated_compound');
      if (COND_OPERATORS.has(this.peek()) || this.peek() === ';') this.at += 1;
      else words.push(this.word().word);
    }
  }

  private redirectsOnly(): Redirect[] {
    const redirects: Redirect[] = [];
    for (let r = this.blanksThenRedirect(); r !== undefined; r = this.blanksThenRedirect()) redirects.push(r);
    return redirects;
  }

  private blanksThenRedirect(): Redirect | undefined { this.skipBlanks(false); return this.redirect(); }

  private redirect(): Redirect | undefined {
    const digits = /^[0-9]+/.exec(this.text.slice(this.at))?.[0] ?? '';
    const op = this.text.slice(this.at + digits.length);
    if (op.startsWith('<(') || op.startsWith('>(')) return undefined;
    if (digits !== '' && !op.startsWith('<') && !op.startsWith('>')) return undefined;
    const heredoc = op.startsWith('<<') && !op.startsWith('<<<');
    const table: readonly (readonly [string, RedirectMode])[] = [
      ['&>>', 'append'], ['&>', 'write'], ['<<<', 'string'], ['<<-', 'heredoc'], ['<<', 'heredoc'], ['>>', 'append'], ['>|', 'write'],
      ['>&', 'duplicate'], ['<>', 'read_write'], ['<&', 'duplicate'], ['>', 'write'], ['<', 'read'],
    ];
    const hit = table.find(([symbol]) => op.startsWith(symbol) && (digits === '' || !symbol.startsWith('&')));
    if (hit === undefined) return undefined;
    this.at += digits.length + hit[0].length;
    this.skipBlanks(false);
    if (this.closes() || ENDS_WORD.has(this.peek())) throw new Stop('missing_redirect_target');
    const raw = this.word();
    const redirect: { mode: RedirectMode; fd?: number; target: Word } = digits === '' ? { mode: hit[1], target: raw.word } : { mode: hit[1], fd: Number(digits), target: raw.word };
    if (heredoc) {
      redirect.target = EMPTY;
      this.pending.push({ redirect, delimiter: raw.word.text, quoted: !raw.plain, strip: hit[0] === '<<-' });
    }
    return redirect;
  }

  // Cut from current position to pair) Skip it; subshells and command replacements share different reasons for not being worthy of the Times
  private inner(unclosed: LexFailure): Script {
    const inner = new Lexer(this.text, ')');
    inner.at = this.at;
    const body = inner.list(NOTHING);
    if (inner.peek() !== ')') throw new Stop(unclosed);
    this.at = inner.at + 1;
    this.pending.push(...inner.pending);
    return body;
  }

  // No quotes.here-document$() in text, inverted
  scanExpansions(subs: Script[]): void {
    while (!this.atEnd()) {
      if (this.peek() === '\\') this.at += 2;
      else if (this.expansion(subs) === undefined) this.at += 1;
    }
  }

  private backtick(): Script {
    let body = '';
    for (;;) {
      if (this.atEnd()) throw new Stop('unterminated_substitution');
      const c = this.peek();
      this.at += 1;
      if (c === '`') break;
      if (c === '\\' && ['`', '\\', '$'].includes(this.peek())) { body += this.peek(); this.at += 1; } else body += c;
    }
    const inner = new Lexer(body, '');
    const script = inner.list(NOTHING);
    inner.readHeredocs();
    return script;
  }

  private skipBalanced(open: string, close: string): void {
    let depth = 1;
    while (depth > 0) {
      if (this.atEnd()) throw new Stop('unterminated_substitution');
      const c = this.peek();
      this.at += 1;
      if (c === '\\') this.at += 1;
      else if (c === open) depth += 1;
      else if (c === close) depth -= 1;
    }
  }

  // $ beginning extension; returning original text, command replacement in subs
  private dollar(subs: Script[]): string {
    const start = this.at;
    this.at += 1;
    if (this.startsWith('((')) { this.at += 2; this.skipBalanced('(', ')'); this.skipBalanced('(', ')'); }
    else if (this.peek() === '(') { this.at += 1; subs.push(this.inner('unterminated_substitution')); }
    else if (this.peek() === '{') { this.at += 1; this.skipBalanced('{', '}'); }
    else if (/[A-Za-z_]/.test(this.peek())) while (/[A-Za-z0-9_]/.test(this.peek())) this.at += 1;
    else if (/[0-9@*#?$!-]/.test(this.peek())) this.at += 1;
    else return '$';
    return this.text.slice(start, this.at);
  }

  // $ Expand or cross-quote: return text as it is and whether it is certain, and the command replaces by inserting subs;not back on roll-out undefined
  private expansion(subs: Script[]): { text: string; exact: boolean } | undefined {
    if (this.peek() === '`') { this.at += 1; subs.push(this.backtick()); return { text: '`…`', exact: false }; }
    if (this.peek() !== '$') return undefined;
    const piece = this.dollar(subs);
    return { text: piece, exact: piece === '$' };
  }

  private word(): RawWord {
    let text = '';
    let exact = true;
    let plain = true;
    let quotedSoFar = false;
    let assignment = false;
    const subs: Script[] = [];
    const tilde = this.peek() === '~';
    for (;;) {
      if (this.closes()) break;
      const c = this.peek();
      if ((c === '<' || c === '>') && this.peek(1) === '(') {
        this.at += 2;
        subs.push(this.inner('unterminated_substitution'));
        text += `${c}(…)`;
        exact = false;
        continue;
      }
      if (ENDS_WORD.has(c)) break;
      if (c === '=' && !assignment && !quotedSoFar && NAME.test(text)) assignment = true;
      if (c === '\\') {
        this.at += 1;
        if (this.peek() === '\n') this.at += 1;
        else if (!this.atEnd()) { text += this.peek(); this.at += 1; plain = false; }
        continue;
      }
      if (c === "'" || c === '"' || (c === '$' && this.peek(1) === "'")) {
        if (c === "'") {
          const close = this.text.indexOf("'", this.at + 1);
          if (close < 0) throw new Stop('unterminated_quote');
          text += this.text.slice(this.at + 1, close);
          this.at = close + 1;
        } else if (c === '"') {
          this.at += 1;
          const inner = this.doubleQuoted(subs);
          text += inner.text;
          exact &&= inner.exact;
        } else {
          this.at += 2;
          while (this.peek() !== "'") { if (this.atEnd()) throw new Stop('unterminated_quote'); this.at += this.peek() === '\\' ? 2 : 1; }
          this.at += 1;
          text += "$'…'";
          exact = false;
        }
        plain = false;
        quotedSoFar = true;
        continue;
      }
      const expanded = this.expansion(subs);
      if (expanded !== undefined) { text += expanded.text; exact &&= expanded.exact; continue; }
      if (c === '*' || c === '?' || c === '[' || c === '{') exact = false;
      text += c;
      this.at += 1;
    }
    return { word: { text, exact, tilde, assignment, substitutions: subs }, plain };
  }

  private doubleQuoted(subs: Script[]): { text: string; exact: boolean } {
    let text = '';
    let exact = true;
    for (;;) {
      if (this.atEnd()) throw new Stop('unterminated_quote');
      const c = this.peek();
      if (c === '"') { this.at += 1; return { text, exact }; }
      const expanded = this.expansion(subs);
      if (expanded !== undefined) { text += expanded.text; exact &&= expanded.exact; continue; }
      if (c === '\\' && ['$', '`', '"', '\\', '\n'].includes(this.peek(1))) {
        if (this.peek(1) !== '\n') text += this.peek(1);
        this.at += 2;
      } else {
        text += c;
        this.at += 1;
      }
    }
  }
}

function expansions(body: string): Script[] {
  const subs: Script[] = [];
  new Lexer(body, '').scanExpansions(subs);
  return subs;
}

export function lexPosix(text: string): LexResult {
  const lexer = new Lexer(text, '');
  try {
    const script = lexer.list(NOTHING);
    lexer.readHeredocs();
    return { ok: true, script };
  } catch (error) {
    // Expected failure: not open, due to classification.Stop And all the other mistakes are thrown out.
    if (!(error instanceof Stop)) throw error;
    return { ok: false, reason: error.reason };
  }
}
