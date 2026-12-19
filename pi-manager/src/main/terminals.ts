// SSH terminals shown in the window.

import { randomUUID } from 'node:crypto';
import type { Client, ClientChannel } from 'ssh2';
import type { Started } from '../shared/types.ts';
import { EDIT_CONFIG, READY_MARK } from './commands.ts';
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

  async start(piId: string, cols: number, rows: number, editConfig: boolean): Promise<Started> {
    try {
      const target = this.monitor.target(piId);
      const { client } = await connect(target);
      client.on('error', () => {});
      return await new Promise(resolve => {
        const pty = { term: 'xterm-256color', cols, rows };
        const opened = (err: Error | undefined, stream: ClientChannel) => {
          if (err) {
            client.end();
            return resolve({ ok: false, error: err.message });
          }
          const id = randomUUID();
          this.open.set(id, { client, stream });
          stream.setEncoding('utf8');   // so a character split between packets survives
          // For the editor: the password goes once echoing is off, and nothing is shown until then
          let early: string | null = editConfig ? '' : null;
          stream.on('data', (d: string) => {
            if (early === null) return this.send(id, d);
            early += d;
            const at = early.indexOf(READY_MARK + '\r\n');
            if (at < 0) return;
            const rest = early.slice(at + READY_MARK.length + 2);
            early = null;
            stream.write(target.login.password + '\n');
            if (rest) this.send(id, rest);
          });
          const gone = () => {
            if (early) this.send(id, early);
            early = null;
            if (this.open.delete(id)) this.send(id, null);
            client.end();
          };
          stream.on('close', gone);
          client.on('close', gone);
          resolve({ ok: true, id });
        };
        if (editConfig) client.exec(EDIT_CONFIG, { pty }, opened);
        else client.shell(pty, opened);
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
