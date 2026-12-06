// Filter proxy default domain name resolution: system resolution (inclusive/)etc/hosts), IPv4 The address is in front.
// Sorting is provisional: the only thing common to developers is IPv4 You can go out and you have a domain name.AAAA Record, try first.IPv4 One less inevitable failure; only IPv6 The name is sorted out.
// The domain name resolution is always made by agents and no decomposition service is available in sandbox (06 Section 4.2 "known gap"); the product entry is not replaced by this function (06 Section 4.3 "Default injection point at the development portal".
import dns from 'node:dns/promises';
import type { HostResolver } from './types.js';

export const systemResolver: HostResolver = async (host) => {
  const found = await dns.lookup(host, { all: true, order: 'ipv4first' });
  return found.map((entry) => entry.address);
};
