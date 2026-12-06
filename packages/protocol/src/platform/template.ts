// 平台清单里路径类字段可以用的变量（06b 第 9 节）：${home}、${tmp}、${dataDir}、${appRoot}、${scratch}。
// 本机服务启动时用 Node 自带的接口把它们展开（与系统无关，不在本包）；这里只管“写的是不是这五个”：
// 拼错一个字母，展开后就是一条字面上带 ${…} 的路径，敏感位置清单里这样的一行等于没写，所以加载清单时就拒绝，不等到运行时。
// 展开的代码和这里认同一组名字：用 PATH_VARIABLES 和 PathVariable，不各抄一份。
import { named, refine, string, type Schema } from '../schema.js';

export const PATH_VARIABLES = ['home', 'tmp', 'dataDir', 'appRoot', 'scratch'] as const;
export type PathVariable = (typeof PATH_VARIABLES)[number];

const KNOWN = new RegExp(`\\$\\{(?:${PATH_VARIABLES.join('|')})\\}`, 'g');
const RULE = '路径里的变量只能是 ' + PATH_VARIABLES.map((name) => '${' + name + '}').join('、') + '（06b 第 9 节）';

// 去掉合格的变量之后不该再剩下 ${：拼错的名字、大小写不对、没写完的 ${home、多出空格的写法都在这里被拦下。
function onlyKnownVariables(value: string): boolean {
  return !value.replace(KNOWN, '').includes('${');
}

/** 路径类字段：不许为空，变量只能用上面五个。 */
export const pathTemplate: Schema<string> = named('PathTemplate', refine(string({ minLength: 1 }), RULE, onlyKnownVariables));

const STARTUP_RULE = '本机服务启动时就要展开、所有 Agent 共用的清单里不得用 ${scratch}（它只在启动某个 Agent 的命令时才有值，06b 第 9 节）';

/** 启动时就展开的路径清单（sandbox.sensitiveReadDeny、systemWriteProtected、tempWritable）：同上，另外不许 ${scratch}。 */
export const startupPathTemplate: Schema<string> = named('StartupPathTemplate', refine(pathTemplate, STARTUP_RULE, (value) => !value.includes('${scratch}')));

/** 环境变量的取值：可以为空（空值也是一种设置），变量同样只能用上面五个。 */
export const templateText: Schema<string> = named('TemplateText', refine(string(), RULE, onlyKnownVariables));
