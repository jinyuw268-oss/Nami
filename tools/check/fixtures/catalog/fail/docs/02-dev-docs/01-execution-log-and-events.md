# 样例：执行记录与事件

### 3.1 领域与归属

| 领域 | 管什么 | 归属章 | 主要产生模块 |
| --- | --- | --- | --- |
| `demo`、`note` | 样例 | 01 | journal |

### 3.2 样例

| 类型 | 什么时候产生 | 产生者 | 关键数据 |
| --- | --- | --- | --- |
| `demo.started`、`demo.stopped` | 开始、结束 | journal | `at` |
| `demo.paused`、`demo.resumed` | 暂停、继续 | journal | — |
| `note.taken` | 记一笔 | runtime | `text` |
| `demo.missing` | 文档里有、代码里没有 | journal | — | <!-- expect: CR-11 -->
