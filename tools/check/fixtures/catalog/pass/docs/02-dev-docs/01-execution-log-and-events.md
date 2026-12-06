# 样例：执行记录与事件

### 3.1 领域与归属

| 领域 | 管什么 | 归属章 | 主要产生模块 |
| --- | --- | --- | --- |
| `demo` | 样例的开始与结束 | 01 | journal |
| `note` | 样例的笔记 | 04 | runtime |

### 3.2 样例

| 类型 | 什么时候产生 | 产生者 | 关键数据 |
| --- | --- | --- | --- |
| `demo.started`、`demo.stopped` | 开始、结束 | journal | `at` |
| `note.taken` | 记一笔 | runtime | `text`（模型文字）；取值写成 `'a' \| 'b'` 也不打乱分列 |
| `note.archived`（停用） | 旧版本写的，不再产生 | runtime | — |
