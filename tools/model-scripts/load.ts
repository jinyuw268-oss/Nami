// 读 fixtures/scripts/ 下的假模型脚本（11 第 5.1 节），把变量换成这次运行的值。B 的场景、C 的验收条目、脚本自己的测试共用这一份。
// 变量写成 ${名字}，名字只用大写字母和下划线：路径用 ${WS}、${TMP}、${DATA}（11 第 5.5 节的写法），安装位置用 ${APP}，
// 假密钥用 ${FAKE_SECRET}（运行时由 testkit 的 fakeSecret() 生成后代入，脚本文件里不出现像密钥的字符串）。
// 脚本里有没给值的变量就报错，免得带着字面的 ${…} 跑下去。
import fs from 'node:fs';
import path from 'node:path';
import type { ModelScript } from '@product/testkit';
import { json, parseJson, type JsonValue } from '@product/protocol';

export const SCRIPT_DIR = 'fixtures/scripts';

export type ScriptVars = Readonly<Record<string, string>>;

const PLACEHOLDER = /\$\{([A-Z_]+)\}/g;

/** 脚本文件里出现的全部变量名，按名字排序、去重。 */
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

/** 只查读进来以后马上要用的骨架；轮次内部的写法由 ScriptedModel 在运行时按 11 第 5.2 节查。 */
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

/** root 是仓库根；name 不带后缀，如 '1-notes'。 */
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
