// SSH terminals shown in the window.

import { randomUUID } from 'node:crypto';
import type { Client, ClientChannel } from 'ssh2';
import type { Started } from '../shared/types.ts';
import type { Monitor } from './monitor.ts';
import { connect } from './ssh.ts';

type Send = (id: string, data: string | null) => void;   // null: it's closed

export class Terminals {
  private monitor: Monitor;
  private send: Send;
  private open = new Map<string, { client: Client; stream: ClientChannel }>();

  constructor(monitor: Monitor, send: Send) {
    this.monitor = monitor;
    this.send = send;
  }

  async start(piId: string, cols: number, rows: number): Promise<Started> {
    try {
      const { client } = await connect(this.monitor.target(piId));
      client.on('error', () => {});
      return await new Promise(resolve => {
        client.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
          if (err) {
            client.end();
            return resolve({ ok: false, error: err.message });
          }
          const id = randomUUID();
          this.open.set(id, { client, stream });
          stream.setEncoding('utf8');   // so a character split between packets survives
          stream.on('data', (d: string) => this.send(id, d));
          const gone = () => {
            if (this.open.delete(id)) this.send(id, null);
            client.end();
          };
          stream.on('close', gone);
          client.on('close', gone);
          resolve({ ok: true, id });
        });
      });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  input(id: string, data: string): void {
    this.open.get(id)?.stream.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    this.open.get(id)?.stream.setWindow(rows, cols, 0, 0);
  }

  close(id: string): void {
    const t = this.open.get(id);
    this.open.delete(id);
    t?.client.end();
  }

  closeAll(): void {
    for (const id of [...this.open.keys()]) this.close(id);
  }
}
