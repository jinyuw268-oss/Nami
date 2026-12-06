// Some of the waiting in the calculations is still in place: collaborative programming may have been written waiting_ended (if programme confirmations are received)closed) ), the cycle shall not be repeated in Article 2 ()I-11).
export function waitOpen(view: object, agentId: string, waitId: string): boolean {
  const agents = Reflect.get(view, 'agents');
  if (typeof agents !== 'object' || agents === null) return true;
  const agent = Reflect.get(agents, agentId);
  if (typeof agent !== 'object' || agent === null) return true;
  const waits = Reflect.get(agent, 'waits');
  if (typeof waits !== 'object' || waits === null) return true;
  return Reflect.get(waits, waitId) !== undefined;
}
