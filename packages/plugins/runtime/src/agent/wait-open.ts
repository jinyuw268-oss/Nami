// 推算里某个等待还在不在：协作编排可能已写过 waiting_ended（如方案确认 closed），循环不得再写第二条（I-11）。
export function waitOpen(view: object, agentId: string, waitId: string): boolean {
  const agents = Reflect.get(view, 'agents');
  if (typeof agents !== 'object' || agents === null) return true;
  const agent = Reflect.get(agents, agentId);
  if (typeof agent !== 'object' || agent === null) return true;
  const waits = Reflect.get(agent, 'waits');
  if (typeof waits !== 'object' || waits === null) return true;
  return Reflect.get(waits, waitId) !== undefined;
}
