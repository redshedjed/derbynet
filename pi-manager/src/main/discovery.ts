// Finds Pis to add: those announcing themselves (derbynet-pi does, once
// updated), and anything else on this network that looks like one over SSH.

import net from 'node:net';
import os from 'node:os';
import { Bonjour } from 'bonjour-service';
import type { Found } from '../shared/types.ts';

const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;

/** This laptop's own networks, leaving out virtual ones and any too big to search. */
export function searchable(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]>): string[] {
  const hosts = new Set<string>();
  for (const [name, list] of Object.entries(interfaces)) {
    if (/vEthernet|WSL|Docker|VirtualBox|VMware|Loopback/i.test(name)) continue;
    for (const a of list ?? []) {
      const prefix = Number(a.cidr?.split('/')[1] ?? 32);
      if (a.family !== 'IPv4' || a.internal || prefix < 22 || prefix > 30) continue;
      const n = a.address.split('.').reduce((x, o) => x * 256 + Number(o), 0);
      const size = 2 ** (32 - prefix), base = Math.floor(n / size) * size;
      for (let i = 1; i < size - 1; ++i) {
        const h = base + i;
        if (h !== n) hosts.add([24, 16, 8, 0].map(s => Math.floor(h / 2 ** s) % 256).join('.'));
      }
    }
  }
  return [...hosts];
}

/** The greeting an SSH server sends on connecting, or '' */
function sshGreeting(host: string): Promise<string> {
  return new Promise(resolve => {
    const s = net.connect({ host, port: 22 });
    const done = (text: string) => { s.destroy(); resolve(text); };
    s.setTimeout(1500, () => done(''));
    s.on('error', () => done(''));
    s.on('data', b => done(b.toString('latin1')));
    s.on('close', () => resolve(''));
  });
}

async function sweep(): Promise<Found[]> {
  const todo = searchable(os.networkInterfaces()), found: Found[] = [];
  await Promise.all(Array.from({ length: 100 }, async () => {
    for (let host; (host = todo.pop()) !== undefined;) {
      // Raspberry Pi OS's SSH says it's Debian's (or Raspbian's)
      if (/Debian|Raspbian/i.test(await sshGreeting(host))) {
        found.push({ host, name: '', source: 'ssh', roles: '', known: false });
      }
    }
  }));
  return found;
}

/** What's been announced, and every address it was announced from. */
async function announced(): Promise<{ found: Found[]; addresses: Set<string> }> {
  const bonjour = new Bonjour(undefined, (e: Error) => console.error('mDNS:', e.message));
  const found = new Map<string, Found>(), addresses = new Set<string>();
  try {
    bonjour.find({ type: 'derbynet-pi' }, s => {
      const ipv4 = (s.addresses ?? []).filter(a => IPV4.test(a)), host = ipv4[0] ?? s.host;
      for (const a of ipv4) addresses.add(a);
      found.set(s.name, { host, name: s.name, source: 'announced', roles: String(s.txt?.roles ?? ''), known: false });
    });
    await new Promise(r => setTimeout(r, 3000));   // long enough for answers to come in
  } finally {
    bonjour.destroy();
  }
  return { found: [...found.values()], addresses };
}

/** known: the addresses of Pis already in the list */
export async function discover(known: ReadonlySet<string>): Promise<Found[]> {
  const [a, s] = await Promise.all([
    announced().catch(e => { console.error('mDNS:', e); return { found: [], addresses: new Set<string>() }; }),
    sweep(),
  ]);
  // A Pi on both LAN and Wi-Fi may still be listed a second time, by its other
  // address.  It can't be added twice: Monitor.test compares serial numbers.
  return [...a.found, ...s.filter(f => !a.addresses.has(f.host))]
    .map(f => ({ ...f, known: known.has(f.host) || known.has(f.name) }))
    .sort((x, y) => x.source.localeCompare(y.source) || x.host.localeCompare(y.host, undefined, { numeric: true }));
}
