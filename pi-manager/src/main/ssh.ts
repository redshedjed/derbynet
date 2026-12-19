// SSH to one Pi: a connection that's kept open and shared by everything that
// needs it.

import { createHash } from 'node:crypto';
import ssh2 from 'ssh2';
import type { Client } from 'ssh2';
import type { Login } from '../shared/types.ts';

export type SshProblem = 'unreachable' | 'login' | 'identity';

export class SshError extends Error {
  kind: SshProblem;
  constructor(kind: SshProblem, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface Target {
  addresses: string[];         // tried in order
  port?: number;
  login: Login;
  hostKey: string;             // '' to accept any, when first adding a Pi
}

export interface Output { code: number | null; stdout: string; stderr: string }

const MAX_OUTPUT = 16_000_000;   // a picture of a screen can take a few million

export function splitHost(host: string): { address: string; port: number } {
  const m = /^([^:]+):(\d+)$/.exec(host.trim());
  return m ? { address: m[1]!, port: Number(m[2]) } : { address: host.trim(), port: 22 };
}

function explain(e: Error & { code?: string }): string {
  switch (e.code) {
    case 'ENOTFOUND': case 'EAI_AGAIN': return 'That name wasn\'t found on the network.';
    case 'ECONNREFUSED': return 'It\'s on, but SSH isn\'t turned on.';
    case 'ETIMEDOUT': case 'EHOSTUNREACH': case 'ENETUNREACH': return 'No answer at that address.';
    case 'ECONNRESET': return 'The connection was cut off.';
  }
  if (/before handshake/i.test(e.message)) return 'It answered, but not over SSH. It may still be starting up.';
  return /timed out/i.test(e.message) ? 'No answer at that address.' : e.message;
}

export interface Connected { client: Client; hostKey: string; address: string }

function connectOne(host: string, target: Target): Promise<Connected> {
  const { address, port } = splitHost(host);
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let hostKey = '', wrongKey = false;
    client.on('ready', () => resolve({ client, hostKey, address: host }));
    client.on('keyboard-interactive', (_n, _i, _l, prompts, finish) =>
      finish(prompts.map(() => target.login.password)));
    client.on('error', (e: Error & { level?: string; code?: string }) => {
      client.end();
      if (wrongKey) {
        reject(new SshError('identity', 'A different machine, or a reinstalled Pi, answered at ' + host + '. The password was not sent to it.'));
      } else if (e.level === 'client-authentication') {
        reject(new SshError('login', 'The Pi didn\'t accept the user name and password.'));
      } else {
        reject(new SshError('unreachable', explain(e)));
      }
    });
    client.on('close', () => reject(new SshError('unreachable', 'The connection was cut off.')));
    client.connect({
      host: address, port,
      username: target.login.username, password: target.login.password,
      tryKeyboard: true,
      readyTimeout: 8000,
      keepaliveInterval: 5000, keepaliveCountMax: 2,
      // Checked before the password is sent
      hostVerifier: (key: Buffer) => {
        hostKey = createHash('sha256').update(key).digest('base64');
        wrongKey = target.hostKey !== '' && hostKey !== target.hostKey;
        return !wrongKey;
      },
    });
  });
}

/** Tries each address. An identity or login problem is reported only if none of them works. */
export async function connect(target: Target): Promise<Connected> {
  if (!target.login.username) throw new SshError('login', 'No user name has been set.');
  let worst: SshError | null = null;
  for (const host of new Set(target.addresses.filter(Boolean))) {
    try {
      return await connectOne(host, target);
    } catch (e) {
      const err = e instanceof SshError ? e : new SshError('unreachable', String(e));
      if (err.kind === 'login') throw err;    // right machine, so other addresses won't help
      if (!worst || (err.kind === 'identity' && worst.kind !== 'identity')) worst = err;
    }
  }
  throw worst ?? new SshError('unreachable', 'No address to try.');
}

export function run(client: Client, command: string, input = '', timeoutMs = 20_000): Promise<Output> {
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout | undefined;
    const fail = (message: string) => {
      clearTimeout(timer);
      client.off('close', closed);
      reject(new SshError('unreachable', message));
    };
    const closed = () => fail('The connection was cut off.');
    timer = setTimeout(() => {
      fail('The Pi took too long to answer.');
      client.destroy();        // it may be hung: start again from a new connection
    }, timeoutMs);
    client.once('close', closed);
    client.exec(command, (err, stream) => {
      if (err) return fail(err.message);
      const out: Buffer[] = [], errs: Buffer[] = [];
      let size = 0;
      const collect = (list: Buffer[]) => (b: Buffer) => {
        if ((size += b.length) <= MAX_OUTPUT) list.push(b);
      };
      stream.on('data', collect(out));
      stream.stderr.on('data', collect(errs));
      stream.on('close', (code: number | null) => {
        clearTimeout(timer);
        client.off('close', closed);
        resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(errs).toString() });
      });
      stream.end(input);
    });
  });
}

export interface LiveOptions {
  input?: string;
  pty?: boolean;
  /** send: types into it, for a command with a terminal */
  onData(text: string, send: (s: string) => void): void;
}

/** Runs something that may take a while, passing on its output as it comes. Returns its exit code, or null if the connection was lost. */
export function runLive(client: Client, command: string, o: LiveOptions): Promise<number | null> {
  return new Promise((resolve, reject) => {
    let code: number | null = null;
    client.once('close', () => resolve(null));
    client.exec(command, o.pty ? { pty: { term: 'dumb', cols: 120, rows: 40 } } : {}, (err, stream) => {
      if (err) return reject(new SshError('unreachable', err.message));
      const send = (s: string) => { stream.write(s); };
      stream.setEncoding('utf8');
      stream.stderr.setEncoding('utf8');
      stream.on('data', (s: string) => o.onData(s, send));
      stream.stderr.on('data', (s: string) => o.onData(s, send));
      stream.on('exit', (c: number | null) => { code = c; });
      stream.on('close', () => resolve(code));
      if (!o.pty) stream.end(o.input ?? '');
    });
  });
}

/** Whether the login may use sudo, with its password if the Pi asks for one. */
export async function canSudo(client: Client, password: string): Promise<boolean> {
  return (await run(client, 'sudo -k -S -p "" true', password + '\n')).code === 0;
}
