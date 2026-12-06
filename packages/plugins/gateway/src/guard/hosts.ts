// Host and Origin (08 Section 5.2): Only used to block browsers (domain name re-belt, cross-site), and authentication never depends on them (5.1)A-03).
// LAN list is also received.Bonjour Name (%1)D-16: for the list of platforms lan.bonjourNameCommand The output plus...local;the system not on the list is only os.hostname.

export function loopbackHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

/** addresses is the current private address of the machine (%2)IPv4), hostname Yes.os.hostname (), bonjourOutput Yes.lan.bonjourNameCommand Standard output.*/
export function lanHosts(port: number, addresses: readonly string[], hostname: string, bonjourOutput?: string): string[] {
  const bonjour = bonjourOutput?.trim() ?? '';
  const names = [...addresses, hostname, ...(bonjour === '' ? [] : [`${bonjour}.local`])];
  return [...new Set(names.map((name) => `${name.toLowerCase()}:${port}`))];
}

export function hostAllowed(host: string | undefined, allowed: readonly string[]): boolean {
  if (host === undefined) return false;
  const wanted = host.toLowerCase();
  return allowed.some((candidate) => candidate.toLowerCase() === wanted);
}

/** No, I don't.Origin Request release (command line tool, co-source)GET They still have to be proven.*/
export function originAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  if (origin === undefined) return true;
  if (!origin.startsWith('http://')) return false;
  return hostAllowed(origin.slice('http://'.length), allowed);
}
