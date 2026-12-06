// Variables available for path categories in the Platform list (06b Section 9: $ {home},${tmp},${dataDir},${appRoot},${scratch}.
// Use this machine when starting Node The interfaces you bring you are going to expand them (not about the system, not the package); here's "Is it written or not?":
// Slurped a letter, and then expanded it to a textual path with $..., and a line like this in the sensitive position list is not written, so it's rejected when loading the list, not until running.
// The code to expand and here identify with a group of names: PATH_VARIABLES and PathVariable I don't want to copy one of them.
import { named, refine, string, type Schema } from '../schema.js';

export const PATH_VARIABLES = ['home', 'tmp', 'dataDir', 'appRoot', 'scratch'] as const;
export type PathVariable = (typeof PATH_VARIABLES)[number];

const KNOWN = new RegExp(`\\$\\{(?:${PATH_VARIABLES.join('|')})\\}`, 'g');
const RULE = '路径里的变量只能是 ' + PATH_VARIABLES.map((name) => '${' + name + '}').join('、') + '（06b 第 9 节）';

// The missing variable should not be left without ${: misspelled name, wrong case, unwritten ${home The extra spaces are stopped here.
function onlyKnownVariables(value: string): boolean {
  return !value.replace(KNOWN, '').includes('${');
}

/** Path type field: Do not leave empty, the variable can only be used for five above.*/
export const pathTemplate: Schema<string> = named('PathTemplate', refine(string({ minLength: 1 }), RULE, onlyKnownVariables));

const STARTUP_RULE = '本机服务启动时就要展开、所有 Agent 共用的清单里不得用 ${scratch}（它只在启动某个 Agent 的命令时才有值，06b 第 9 节）';

/** List of paths that are active at startup (sandbox.sensitiveReadDeny, systemWriteProtected, tempWritable Idem, no more scratch}. */
export const startupPathTemplate: Schema<string> = named('StartupPathTemplate', refine(pathTemplate, STARTUP_RULE, (value) => !value.includes('${scratch}')));

/** The value of the environment variable: it can be empty (a range of values is also set), and the variable can be used only for the five above.*/
export const templateText: Schema<string> = named('TemplateText', refine(string(), RULE, onlyKnownVariables));
