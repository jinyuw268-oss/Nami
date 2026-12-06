// Run a check: runCheck Calculate CheckReport (not printed); main When the command runs (11 input output of Section 3.1).
// End of each check file: if (import.meta.main) process.exitCode = await main (check);
import fs from 'node:fs';
import path from 'node:path';
import { applyAllowList } from './allow.js';
import { listFiles, repoRoot, selectFiles } from './files.js';
import { parseCheckArgs, type Selection } from './options.js';
import { exitCodeOf, formatFinding, sortFindings, summaryLine, type CheckContext, type CheckDefinition, type CheckReport, type Finding, type RawFinding } from './report.js';

function strip(raw: RawFinding): Finding {
  return { rule: raw.rule, file: raw.file, line: raw.line, col: raw.col, message: raw.message, hint: raw.hint };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runCheck(def: CheckDefinition, root: string, selection: Selection): Promise<CheckReport> {
  const startedAt = Date.now();
  const mode = selection.kind === 'all' ? 'all' : 'files';
  const base = { check: def.name, rules: def.rules, startedAt };
  try {
    const all = listFiles(root);
    const selected = selectFiles(root, selection);
    const files = selected ?? all;
    const texts = new Map<string, string>();
    const readText = (file: string): string => {
      const cached = texts.get(file);
      if (cached !== undefined) return cached;
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      texts.set(file, text);
      return text;
    };
    const summary: Record<string, unknown> = {};
    const ctx: CheckContext = { root, mode, files, allFiles: () => all, readText, summary };
    let raw = await def.run(ctx);
    if (selected !== undefined && def.fileScoped !== false) {
      const chosen = new Set(selected);
      raw = raw.filter((f) => chosen.has(f.file) || (f.related ?? []).some((file) => chosen.has(file)));
    }
    let findings = raw.map(strip);
    let allowUsed: CheckReport['allowUsed'] = [];
    if (def.allow === true) {
      const applied = applyAllowList(root, def.name, def.rules[0] ?? `check:${def.name}`, findings, readText, mode === 'all', def.allowPolicy);
      findings = applied.findings;
      allowUsed = applied.used;
    }
    findings = sortFindings(findings);
    const result = findings.length === 0 ? 'pass' : 'fail';
    const attached = Object.keys(summary).length > 0 ? { summary } : {};
    return { ...base, scope: { mode, files: files.length }, result, findings, allowUsed, durationMs: Date.now() - startedAt, ...attached };
  } catch (error) {
    return { ...base, scope: { mode, files: 0 }, result: 'error', findings: [], allowUsed: [], durationMs: Date.now() - startedAt, error: messageOf(error) };
  }
}

export async function main(def: CheckDefinition, argv: readonly string[] = process.argv.slice(2), print: (line: string) => void = console.log): Promise<0 | 1 | 2> {
  let options;
  try {
    options = parseCheckArgs(argv, repoRoot);
  } catch (error) {
    // Expected failure: error in command line parameters, reporting by Script Error by Yourself.
    print(`ERROR ${messageOf(error)}`);
    print(`CHECK ${def.name} FAIL findings=0 allow_used=0`);
    return 2;
  }
  const report = await runCheck(def, options.root, options.selection);
  for (const finding of report.findings) print(formatFinding(finding));
  if (report.error !== undefined) print(`ERROR ${report.error}`);
  print(summaryLine(report));
  if (options.json !== undefined) {
    const out = path.resolve(options.json);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  }
  return exitCodeOf(report);
}
