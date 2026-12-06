// Agent 定义 AgentSpec（04 第 2.1 节）：agent.created 的数据就是一份 AgentSpec，字段由 protocol 的 AgentCreatedData 定，这里只起 04 的名字。
import type { AgentCreatedData } from '@product/protocol';

export type AgentSpec = AgentCreatedData;
