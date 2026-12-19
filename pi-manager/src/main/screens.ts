// What's on each Pi's screen: small pictures every so often, and a live view
// (VNC).  Nothing listens on the network: wayvnc is started only while someone
// is watching, on a socket only that login can open, and reached through SSH.

import { randomUUID } from 'node:crypto';
import type { Client, ClientChannel } from 'ssh2';
import type { Shot, Started, Still } from '../shared/types.ts';
import type { Monitor } from './monitor.ts';
import { connect } from './ssh.ts';

const EVERY_MS = 30_000;

// Raspberry Pi OS's desktop (Bookworm and later) is a Wayland one, run by the
// user who's logged in automatically
const SESSION = `
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
S=$(ls -d "$XDG_RUNTIME_DIR"/wayland-? 2>/dev/null | head -n 1)
[ -S "$S" ] || exit 3
export WAYLAND_DISPLAY=$(basename "$S")
`;

// (PNG, since Debian's grim is built without JPEG)
const picture = (scale: number) => SESSION + `
command -v grim >/dev/null || exit 4
set -o pipefail
timeout 8 grim -s ${scale} - | base64 -w0
`;
const SMALL = picture(0.2), LARGE = picture(0.6);

const SOCKET_MARK = '::socket ';
// Runs until its input ends, which it does when the connection goes
const LIVE = 'bash -c \'' + (SESSION + `
command -v wayvnc >/dev/null || exit 4
D=$(mktemp -d "$XDG_RUNTIME_DIR/pi-manager.XXXXXX") || exit 5
: > "$D/config"
wayvnc -u -f 20 -C "$D/config" -S "$D/control" "$D/vnc" >&2 &
P=$!
clean() {
    kill $P 2>/dev/null
    rm -rf "$D"
    # Out of the way again
    command -v wlrctl >/dev/null && timeout 2 wlrctl pointer move 10000 10000
}
trap clean EXIT
for i in $(seq 50) ; do
    [ -S "$D/vnc" ] && break
    kill -0 $P 2>/dev/null || exit 5
    sleep 0.1
done
echo "${SOCKET_MARK}$D/vnc"
while read -r _ ; do : ; done
`).replaceAll('\'', '\'\\\'\'') + '\'';

function why(code: number | null): string {
  switch (code) {
    case 3: return 'No desktop is running for this login, so there\'s no screen to show.';
    case 4: return 'This Pi is missing the program for that. Update DerbyNet on it to install it.';
    default: return 'The Pi couldn\'t show its screen. Is a display connected?';
  }
}

export class Screens {
  private monitor: Monitor;
  private wanted: () => boolean;
  private changed: (shots: Record<string, Shot>) => void;
  private send: (id: string, data: Uint8Array | null) => void;
  private shots: Record<string, Shot> = {};
  private tried = new Map<string, number>();
  private live = new Map<string, { client: Client; stream: ClientChannel }>();
  private timer: NodeJS.Timeout;

  /** wanted: whether anyone's looking, so the Pis aren't kept busy for nothing. send: null when it has closed. */
  constructor(monitor: Monitor, wanted: () => boolean, changed: (shots: Record<string, Shot>) => void,
              send: (id: string, data: Uint8Array | null) => void) {
    this.monitor = monitor;
    this.wanted = wanted;
    this.changed = changed;
    this.send = send;
    this.timer = setInterval(() => this.look(), 2000);
  }

  all(): Record<string, Shot> { return this.shots; }

  private look(): void {
    const pis = this.monitor.state().pis, now = Date.now();
    for (const id of Object.keys(this.shots)) if (!pis.some(p => p.id === id)) delete this.shots[id];
    if (!this.wanted()) return;
    for (const p of pis) {
      if (p.link !== 'online' || p.planned || now - (this.tried.get(p.id) ?? 0) < EVERY_MS) continue;
      this.tried.set(p.id, now);
      void this.take(p.id, SMALL).then(r => {
        if (r.ok) this.shots[p.id] = { image: r.image, at: Date.now() };
        else if (r.gone) delete this.shots[p.id];
        else return;
        this.changed(this.shots);
      });
    }
  }

  private async take(piId: string, script: string): Promise<Still & { gone?: boolean }> {
    try {
      const { code, stdout } = await this.monitor.run(piId, script);
      if (code !== 0 || !/^[A-Za-z0-9+/=]+$/.test(stdout.trim())) return { ok: false, error: why(code), gone: code === 3 || code === 4 };
      return { ok: true, image: 'data:image/png;base64,' + stdout.trim() };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async still(piId: string): Promise<Still> {
    const r = await this.take(piId, LARGE);
    return r.ok ? r : { ok: false, error: r.error };
  }

  async open(piId: string): Promise<Started> {
    let client: Client | undefined;
    try {
      ({ client } = await connect(this.monitor.target(piId)));
      const c = client;
      c.on('error', () => {});
      const socket = await new Promise<string>((resolve, reject) => {
        let out = '', code: number | null = null;
        c.on('close', () => reject(new Error('The connection was lost.')));
        c.exec(LIVE, (err, s) => {
          if (err) return reject(err);
          s.stderr.resume();
          s.on('data', (b: Buffer) => {
            out += b.toString();
            const m = new RegExp(SOCKET_MARK + '(/\\S+)\\n').exec(out);
            if (m) resolve(m[1]!);
          });
          s.on('exit', (n: number | null) => { code = n; });
          s.on('close', () => { reject(new Error(why(code))); c.end(); });
        });
      });
      const stream = await new Promise<ClientChannel>((resolve, reject) =>
        c.openssh_forwardOutStreamLocal(socket, (err, s) => err ? reject(err) : resolve(s)));
      const id = randomUUID();
      this.live.set(id, { client: c, stream });
      stream.on('data', (b: Buffer) => this.send(id, new Uint8Array(b)));
      const gone = () => {
        if (this.live.delete(id)) this.send(id, null);
        c.end();
      };
      stream.on('close', gone);
      c.on('close', gone);
      return { ok: true, id };
    } catch (e) {
      client?.end();
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  input(id: string, data: Uint8Array): void {
    this.live.get(id)?.stream.write(Buffer.from(data));
  }

  close(id: string): void {
    const s = this.live.get(id);
    this.live.delete(id);
    s?.client.end();
  }

  closeAll(): void {
    clearInterval(this.timer);
    for (const id of [...this.live.keys()]) this.close(id);
  }
}
