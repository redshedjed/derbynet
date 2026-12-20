// Finds Pis to add: those announcing themselves (derbynet-pi does, once
// updated), and anything else on this network that looks like one over SSH.

import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import dns from 'dns-packet';
import type { Found } from '../shared/types.ts';

const VIRTUAL = /vEthernet|WSL|Docker|VirtualBox|VMware|Loopback/i;

/** This laptop's own networks, leaving out virtual ones and any too big to search. */
export function searchable(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]>): string[] {
  const hosts = new Set<string>();
  for (const [name, list] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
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

/** A Pi that answered, and where from: the best address to use comes first. */
export interface Heard { name: string; roles: string; addresses: string[] }

const SERVICE = '_derbynet-pi._tcp.local';

/** The Pis described by one answer, each by its name. */
export function readAnswer(message: Buffer): { name: string; roles: string }[] {
  const packet = dns.decode(message);
  const records = [...packet.answers ?? [], ...packet.additionals ?? []];
  return records.flatMap(r => {
    if (r.type !== 'PTR' || r.name.toLowerCase() !== SERVICE || r.ttl === 0) return [];
    const txt = records.find(t => t.type === 'TXT' && t.name === r.data);
    const roles = txt?.type === 'TXT' ? [txt.data].flat().map(String).find(t => t.startsWith('roles=')) : undefined;
    return [{ name: r.data.slice(0, -SERVICE.length - 1), roles: roles?.slice(6) ?? '' }];
  });
}

/** Ordinary addresses, then self-assigned ones, then IPv6. */
export function preference(address: string): number {
  return address.includes(':') ? 2 : address.startsWith('169.254.') ? 1 : 0;
}

/** Asks on one of this laptop's addresses; heard gets each answer, and where it came from. */
function ask(a: os.NetworkInterfaceInfo, heard: (message: Buffer, from: string) => void): Promise<void> {
  const six = a.family === 'IPv6', scope = six ? '%' + a.scopeid : '';
  const query = dns.encode({ type: 'query', id: 1, questions: [{ type: 'PTR', name: SERVICE }] });
  return new Promise(resolve => {
    const socket = dgram.createSocket(six ? 'udp6' : 'udp4');
    const send = () => {
      try { socket.send(query, 5353, six ? 'ff02::fb' + scope : '224.0.0.251', () => {}); } catch { /* closed */ }
    };
    const again = setTimeout(send, 1000);   // in case the first was lost
    const done = () => {
      clearTimeout(again);
      clearTimeout(end);
      try { socket.close(); } catch { /* already closed */ }
      resolve();
    };
    const end = setTimeout(done, 3000);     // long enough for answers to come in
    socket.on('error', done);               // say, the adapter was just unplugged
    socket.on('message', (message, from) => {
      const local = from.address.startsWith('fe80:') && !from.address.includes('%');
      heard(message, from.address + (local ? scope : ''));
    });
    // From a port of our own, not mDNS's: the answers then come straight back
    // to it, which Windows Firewall allows without being asked
    socket.bind(0, a.address + scope, () => {
      try { socket.setMulticastInterface(six ? '::' + scope : a.address); } catch { return done(); }
      send();
    });
  });
}

/**
 * The Pis that answer, asked for on every adapter: Windows would otherwise pick
 * one, say the Wi-Fi when the Pis are on a cable.  Asking over IPv6 too finds a
 * Pi that has no IPv4 address, for want of a router to give it one.
 */
export async function listen(): Promise<Heard[]> {
  const pis = new Map<string, Heard>(), asking: Promise<void>[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of list ?? []) {
      if (a.internal || (a.family === 'IPv6' && !a.address.startsWith('fe80:'))) continue;
      asking.push(ask(a, (message, from) => {
        try {
          for (const { name, roles } of readAnswer(message)) {
            const pi = pis.get(name) ?? { name, roles, addresses: [] };
            pi.roles ||= roles;                   // not in every answer
            if (!pi.addresses.includes(from)) pi.addresses.push(from);
            pis.set(name, pi);
          }
        } catch { /* not an answer we understand */ }
      }));
    }
  }
  await Promise.all(asking);
  for (const pi of pis.values()) pi.addresses.sort((x, y) => preference(x) - preference(y));
  return [...pis.values()];
}

/** known: the addresses of Pis already in the list */
export async function discover(known: ReadonlySet<string>): Promise<Found[]> {
  const [heard, s] = await Promise.all([listen(), sweep()]);
  const addresses = new Set(heard.flatMap(h => h.addresses));
  const a = heard.map((h): Found => ({ host: h.addresses[0]!, name: h.name, source: 'announced', roles: h.roles, known: false }));
  // A Pi on both LAN and Wi-Fi may still be listed a second time, by its other
  // address.  It can't be added twice: Monitor.test compares serial numbers.
  return [...a, ...s.filter(f => !addresses.has(f.host))]
    .map(f => ({ ...f, known: known.has(f.host) || known.has(f.name) }))
    .sort((x, y) => x.source.localeCompare(y.source) || x.host.localeCompare(y.host, undefined, { numeric: true }));
}
