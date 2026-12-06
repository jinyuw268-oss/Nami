// Read it.fixtures/scripts/, replace the variable with the value of this operation.B The scene, C The acceptance entries, the scripts share the same.
// Variable {name}, name only in capital letters and underlineds: path is ${WS},${TMP},${DATA}(11 §5.5), install location with ${APP},
// False key with ${)FAKE_SECRET} (Run-time by testkit It's...fakeSecret () Generate offspring, no key-like strings in the script file).
// If you have a variable in your script that's not worth, you're gonna miss it before you run off with a paper.
import fs from 'node:fs';
import path from 'node:path';
import type { ModelScript } from '@product/testkit';
import { json, parseJson, type JsonValue } from '@product/protocol';

export const SCRIPT_DIR = 'fixtures/scripts';

export type ScriptVars = Readonly<Record<string, string>>;

const PLACEHOLDER = /\$\{([A-Z_]+)\}/g;

/** All the variables that appear in the script file, sort by name, and weigh.*/
export function placeholdersOf(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? ''))].sort();
}

function substitute(value: JsonValue, vars: ScriptVars, missing: Set<string>): JsonValue {
  if (typeof value === 'string') {
    return value.replace(PLACEHOLDER, (whole, name: string) => {
      const given = vars[name];
      if (given === undefined) missing.add(name);
      return given ?? whole;
    });
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, vars, missing));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, vars, missing)]));
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Just read the skeletons that will be used as soon as they come in; the internal writing of the wheel is done by ScriptedModel Run by 11 Section 5.2.*/
function shapeProblems(v: JsonValue): string[] {
  if (!isObject(v)) return ['脚本要是对象'];
  const problems: string[] = [];
  if (v['format'] !== 1) problems.push('format 要是 1');
  if (typeof v['name'] !== 'string') problems.push('缺 name');
  if (!isObject(v['clock']) || typeof v['clock']['startAt'] !== 'number') problems.push('缺 clock.startAt');
  if (!isObject(v['ids']) || typeof v['ids']['seed'] !== 'number') problems.push('缺 ids.seed');
  const models = v['models'];
  if (!isObject(models) || Object.keys(models).length === 0) return [...problems, 'models 要有至少一个模型'];
  for (const [id, def] of Object.entries(models).sort(([a], [b]) => a.localeCompare(b))) {
    if (!isObject(def) || !isObject(def['caps'])) problems.push(`${id}：缺 caps`);
    else if (!Array.isArray(def['turns']) || def['turns'].some((t) => !isObject(t) || typeof t['id'] !== 'string')) problems.push(`${id}：turns 要是带 id 的对象列表`);
  }
  return problems;
}

function isModelScript(v: JsonValue): v is JsonValue & ModelScript {
  return shapeProblems(v).length === 0;
}

/** root (a) Base of the warehouse; name Without suffix, e.g. '1-notes'. */
export function loadModelScript(root: string, name: string, vars: ScriptVars = {}): ModelScript {
  const file = path.join(root, SCRIPT_DIR, `${name}.script.json`);
  const parsed = parseJson(fs.readFileSync(file, 'utf8'), json());
  if (!parsed.ok) throw new Error(`${file} 不是合法的 JSON：${parsed.issues.map((i) => i.message).join('；')}`);
  const missing = new Set<string>();
  const value = substitute(parsed.value, vars, missing);
  if (missing.size > 0) throw new Error(`${name} 里的变量没有给值：${[...missing].sort().join('、')}`);
  if (!isModelScript(value)) throw new Error(`${name} 的格式不对：${shapeProblems(value).join('；')}`);
  if (value.name !== name) throw new Error(`${name} 的 name 写成了 ${value.name}`);
  return value;
}
