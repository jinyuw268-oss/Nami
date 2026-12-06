// The fixed text of the program card (07 Section 5.3). The model is not spelled in these sentences.

const CLIPPED = { maxMode: '档位', layers: '层', apps: '软件', mcpServers: '外部工具' } as const;
export type ClippedField = keyof typeof CLIPPED;

export const PLAN_TEXTS = Object.freeze({
  title: (revision: number, status: string): string => `主管的拆分方案 · 第 ${revision} 版 · ${status}`,
  lead: (revision: number, at: string, added: number, removed: number, changed: number): string =>
    `主管中途改了：第 ${revision} 版 · ${at} · 加了 ${added} 项、删了 ${removed} 项、改了 ${changed} 项`,
  clipped: (items: readonly { readonly itemId: string; readonly fields: readonly ClippedField[] }[]): string =>
    `确认后这些 Agent 的权限会被压回到主管的范围：${items.map((item) => `${item.itemId}（${item.fields.map((field) => CLIPPED[field]).join('、')}）`).join('、')}`,
  sites: (hosts: readonly string[]): string => `确认方案即允许本任务访问：${hosts.join('、')}`,
  summary: '主管汇总交付',
  field: { title: '标题', brief: '说明', assignee: '负责人', layers: '层', dependsOn: '依赖', expectedOutputs: '预期产出', sites: '网站', provider: '提供者' } as Readonly<Record<string, string>>,
});
